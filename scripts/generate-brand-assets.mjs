/** Generate the Nexora Emerald PNG brand kit from the traced master artwork.
 * No native libraries, remote images, or network calls required during Vercel builds.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { renderEmeraldBrand } from './nexora-emerald-art.mjs';

const ROOT = process.cwd();
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const tag = Buffer.from(type);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const check = Buffer.alloc(4); check.writeUInt32BE(crc32(Buffer.concat([tag, data])));
  return Buffer.concat([length, tag, data, check]);
}
function writePng(filename, image) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(image.w, 0); ihdr.writeUInt32BE(image.h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(image.h * (1 + image.w * 4));
  for (let y = 0; y < image.h; y++) {
    const dest = y * (1 + image.w * 4);
    raw[dest] = 1; // Sub filter: helps keep gradients and transparency lossless.
    for (let x = 0; x < image.w * 4; x++) {
      const v = image.pixels[(y * image.w * 4) + x];
      const prior = x >= 4 ? image.pixels[(y * image.w * 4) + x - 4] : 0;
      raw[dest + 1 + x] = (v - prior + 256) & 255;
    }
  }
  const output = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
  const out = join(ROOT, 'public', filename);
  mkdirSync(join(out, '..'), { recursive: true });
  writeFileSync(out, output);
  return output;
}
function resize(img, w, h) {
  const result = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sourceY = Math.max(0, Math.min(img.h - 1, (y + 0.5) * img.h / h - 0.5));
    const y0 = Math.floor(sourceY), y1 = Math.min(img.h - 1, y0 + 1), dy = sourceY - y0;
    for (let x = 0; x < w; x++) {
      const sourceX = Math.max(0, Math.min(img.w - 1, (x + 0.5) * img.w / w - 0.5));
      const x0 = Math.floor(sourceX), x1 = Math.min(img.w - 1, x0 + 1), dx = sourceX - x0;
      const out = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        const tl = img.pixels[(y0 * img.w + x0) * 4 + c];
        const tr = img.pixels[(y0 * img.w + x1) * 4 + c];
        const bl = img.pixels[(y1 * img.w + x0) * 4 + c];
        const br = img.pixels[(y1 * img.w + x1) * 4 + c];
        result[out + c] = Math.round((tl * (1 - dx) + tr * dx) * (1 - dy) + (bl * (1 - dx) + br * dx) * dy);
      }
    }
  }
  return { w, h, pixels: result };
}
function crop(image, x, y, w, h) {
  const pixels = Buffer.alloc(w * h * 4);
  for (let row = 0; row < h; row++) image.pixels.copy(pixels, row * w * 4, ((y + row) * image.w + x) * 4, ((y + row) * image.w + x + w) * 4);
  return { w, h, pixels };
}
/** Transparent PNG for browser tabs: only the official Nexora symbol, never the PWA background. */
function tabFavicon(symbol, size) {
  const pixels = Buffer.alloc(size * size * 4);
  const height = Math.round(size * 0.9);
  const width = Math.round(height * symbol.w / symbol.h);
  const scaled = resize(symbol, width, height);
  const left = Math.floor((size - width) / 2);
  const top = Math.floor((size - height) / 2);
  for (let y = 0; y < height; y++) {
    scaled.pixels.copy(
      pixels,
      ((y + top) * size + left) * 4,
      y * width * 4,
      (y + 1) * width * 4,
    );
  }
  return { w: size, h: size, pixels };
}

function appIcon(symbol, size, maskable = false) {
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const glow = Math.max(0, 1 - Math.hypot(x / size - 0.17, y / size - 0.12) / 1.1);
      pixels[i] = Math.round(10 + glow * 8);
      pixels[i + 1] = Math.round(25 + glow * 15);
      pixels[i + 2] = Math.round(19 + glow * 12);
      pixels[i + 3] = 255;
    }
  }
  const proportion = maskable ? 0.61 : 0.72;
  const side = Math.round(size * proportion);
  const height = side;
  const width = Math.round(height * symbol.w / symbol.h);
  const scaled = resize(symbol, width, height);
  const top = Math.floor((size - height) / 2), left = Math.floor((size - width) / 2);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const src = (y * width + x) * 4, dst = ((y + top) * size + x + left) * 4;
    const alpha = scaled.pixels[src + 3] / 255;
    for (let c = 0; c < 3; c++) pixels[dst + c] = Math.round(scaled.pixels[src + c] * alpha + pixels[dst + c] * (1 - alpha));
  }
  return { w: size, h: size, pixels };
}


function horizontalLogo(image) {
  const width = 556, height = 128;
  const pixels = Buffer.alloc(width * height * 4);
  const icon = resize(crop(image, 112, 63, 236, 245), 112, 116);
  const name = resize(crop(image, 19, 310, 415, 92), 403, 89);
  const paste = (part, px, py) => {
    for (let y = 0; y < part.h; y++) {
      const targetStart = ((y + py) * width + px) * 4;
      part.pixels.copy(pixels, targetStart, y * part.w * 4, (y + 1) * part.w * 4);
    }
  };
  paste(icon, 4, 6);
  paste(name, 143, 20);
  return { w: width, h: height, pixels };
}

const logo = renderEmeraldBrand('light');
const darkLogo = renderEmeraldBrand('dark');
const symbol = crop(logo, 112, 63, 236, 245);
const darkSymbol = crop(darkLogo, 112, 63, 236, 245);
writePng('branding/nexora-logo-light.png', logo);
writePng('branding/nexora-logo-dark.png', darkLogo);
const pdfLightLogoPng = writePng('branding/nexora-horizontal-light.png', horizontalLogo(logo));
// Same official artwork, just the wordmark; the login orbit already contains the symbol.
writePng('branding/nexora-wordmark-light.png', crop(logo, 19, 310, 415, 92));
writePng('branding/nexora-wordmark-dark.png', crop(darkLogo, 19, 310, 415, 92));
// Compartir la variante PNG transparente de alto contraste con los PDF.
// El build genera el base64 localmente: no depende de red ni de CSS al exportar.
const excelDarkLogoPng = writePng('branding/nexora-horizontal-dark.png', horizontalLogo(darkLogo));
writeFileSync(join(ROOT, 'scripts/nexora-excel-logo.b64'), excelDarkLogoPng.toString('base64'));
writeFileSync(join(ROOT, 'scripts/nexora-pdf-logo.b64'), pdfLightLogoPng.toString('base64'));
writePng('branding/nexora-symbol.png', resize(symbol, 384, 400));
writePng('branding/nexora-symbol-dark.png', resize(darkSymbol, 384, 400));
// Icono de instalación aprobado el 10 de diciembre de 2026.
 // Recurso derivado del PNG RGBA aprobado: 192px, paleta RGB de 64 colores,
 // canal alfa independiente. Sin acceso a red ni dependencia de decodificadores nativos.
const encodedIcon = Buffer.from(readFileSync(join(ROOT, 'scripts/nexora-app-icon-20261210.b64'), 'utf8').trim(), 'base64');
if (createHash('sha256').update(encodedIcon).digest('hex') !== '461d82bb2d3a5c4bfe032e1ab3f02f12e1889ed19e241c3309b63a862e00a5a9') {
  throw new Error('Nexora app icon integrity check failed');
}
const side = 192, count = side * side, palette = encodedIcon.subarray(0, 192);
const planes = inflateSync(encodedIcon.subarray(192));
if (planes.length !== count * 2) throw new Error('Nexora app icon invalid dimensions');
const iconPixels = Buffer.alloc(count * 4);
for (let i = 0; i < count; i++) {
  const index = planes[i] * 3;
  if (index >= palette.length) throw new Error('Nexora app icon invalid palette index');
  const alpha = planes[count + i];
  if (alpha) {
    iconPixels[i * 4] = palette[index];
    iconPixels[i * 4 + 1] = palette[index + 1];
    iconPixels[i * 4 + 2] = palette[index + 2];
  }
  iconPixels[i * 4 + 3] = alpha;
}
const approvedIcon = { w: side, h: side, pixels: iconPixels };
const approvedSymbol = crop(approvedIcon, 24, 17, 144, 159);
// Interpolar en alfa premultiplicado para no oscurecer el borde transparente.
function resizeAppIcon(image, size) {
  if (size === image.w && size === image.h) return image;
  const pixels = Buffer.from(image.pixels);
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3] / 255;
    for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(pixels[i + c] * a);
  }
  const scaled = resize({ ...image, pixels }, size, size);
  for (let i = 0; i < scaled.pixels.length; i += 4) {
    const a = scaled.pixels[i + 3] / 255;
    if (a) for (let c = 0; c < 3; c++) scaled.pixels[i + c] = Math.min(255, Math.round(scaled.pixels[i + c] / a));
  }
  return scaled;
}
for (const size of [32, 48]) writePng(`icons/favicon-${size}.png`, tabFavicon(approvedSymbol, size));
// Iconos purpose=any: PNG sin recuadro, para escritorio y launchers compatibles.
for (const size of [192, 512]) writePng(`icons/icon-${size}.png`, resizeAppIcon(approvedIcon, size));
// Android maskable y Apple Touch requieren una superficie opaca para sus máscaras.
// Se conserva una variante verde oscuro, con el mismo símbolo y margen de seguridad.
writePng('icons/apple-touch-icon.png', appIcon(approvedSymbol, 180));
writePng('icons/icon-maskable-512.png', appIcon(approvedSymbol, 512, true));
// Compatibilidad con accesos antiguos: servir la nueva imagen también en el nombre histórico.
writePng('icons/logo-bodega6a.png', resizeAppIcon(approvedIcon, 512));

// Replace the browser's legacy favicon fallback and SVG fallback as well.
const favicon = readFileSync(join(ROOT, 'public/icons/favicon-32.png'));
const icoHeader = Buffer.alloc(22);
icoHeader.writeUInt16LE(1, 2); // ICO format
icoHeader.writeUInt16LE(1, 4); // one image
icoHeader[6] = 32; icoHeader[7] = 32;
icoHeader.writeUInt16LE(1, 10);
icoHeader.writeUInt16LE(32, 12);
icoHeader.writeUInt32LE(favicon.length, 14);
icoHeader.writeUInt32LE(22, 18);
writeFileSync(join(ROOT, 'public/favicon.ico'), Buffer.concat([icoHeader, favicon]));
const icon512 = readFileSync(join(ROOT, 'public/icons/icon-512.png'));
const svgIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><image width="512" height="512" href="data:image/png;base64,${icon512.toString('base64')}"/></svg>`;
writeFileSync(join(ROOT, 'public/icons/icon.svg'), svgIcon);
console.log('Nexora branding: PNG logo, light/dark theme, favicon and PWA icons generated');