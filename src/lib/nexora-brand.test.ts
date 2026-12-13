import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

const asPng = (name: string) => {
  const content = readFileSync(`public/${name}`);
  expect(content.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { width: content.readUInt32BE(16), height: content.readUInt32BE(20), bytes: content.length };
};

describe("Nexora branding for web and installable app", () => {
  it("generates genuine PNGs without remote dependencies for light/dark themes and the PWA", () => {
    execFileSync(process.execPath, ["scripts/generate-brand-assets.mjs"]);

    for (const variant of ["light", "dark"]) {
      expect(asPng(`branding/nexora-horizontal-${variant}.png`)).toMatchObject({ width: 556, height: 128 });
      expect(asPng(`branding/nexora-logo-${variant}.png`)).toMatchObject({ width: 448, height: 448 });
    }
    expect(asPng("branding/nexora-symbol.png")).toMatchObject({ width: 384, height: 400 });
    expect(asPng("branding/nexora-symbol-dark.png")).toMatchObject({ width: 384, height: 400 });
    const hash = (path: string) => createHash("sha256").update(readFileSync(`public/branding/${path}`)).digest("hex");
    expect(hash("nexora-logo-light.png")).not.toBe(hash("nexora-logo-dark.png"));
    expect(hash("nexora-symbol.png")).not.toBe(hash("nexora-symbol-dark.png"));
    expect(readFileSync("scripts/generate-brand-assets.mjs", "utf8")).toContain("renderEmeraldBrand");

    expect(asPng("icons/favicon-32.png")).toMatchObject({ width: 32, height: 32 });
    expect(asPng("icons/favicon-48.png")).toMatchObject({ width: 48, height: 48 });
    // Los iconos estándar son transparentes; los de máscara son opacos.
    for (const [filename, alpha] of [
      ["favicon-32.png", 0], ["favicon-48.png", 0],
      ["icon-192.png", 0], ["icon-512.png", 0],
      ["icon-maskable-512.png", 255], ["apple-touch-icon.png", 255],
    ] as const) {
      const buffer = readFileSync(`public/icons/${filename}`);
      const idatChunks: Buffer[] = [];
      for (let at = 8; at < buffer.length;) {
        const length = buffer.readUInt32BE(at);
        const type = buffer.toString("ascii", at + 4, at + 8);
        if (type === "IDAT") idatChunks.push(buffer.subarray(at + 8, at + 8 + length));
        at += length + 12;
        if (type === "IEND") break;
      }
      const decoded = inflateSync(Buffer.concat(idatChunks));
      expect(decoded[0]).toBe(1);
      expect(decoded[4]).toBe(alpha);
    }
    expect(asPng("icons/apple-touch-icon.png")).toMatchObject({ width: 180, height: 180 });
    expect(asPng("icons/icon-192.png")).toMatchObject({ width: 192, height: 192 });
    expect(asPng("icons/icon-512.png")).toMatchObject({ width: 512, height: 512 });
    expect(asPng("icons/icon-maskable-512.png")).toMatchObject({ width: 512, height: 512 });
    for (const file of ["branding/nexora-horizontal-light.svg","branding/nexora-horizontal-dark.svg","branding/nexora-symbol.svg","branding/nexora-symbol-dark.svg","branding/nexora-logo-light.svg","branding/nexora-logo-dark.svg","icons/icon.svg"]) {
      const svg = readFileSync(`public/${file}`, "utf8");
      expect(svg).toContain("<path");
      expect(svg).toContain("<linearGradient");
      expect(svg).not.toContain("<image");
      expect(svg).not.toContain("data:image/png");
    }
    for (const theme of ["light","dark"]) {
      expect(readFileSync(`public/branding/nexora-access-symbol-${theme}.svg`, "utf8")).toBe(readFileSync(`public/branding/nexora-symbol${theme === "dark" ? "-dark" : ""}.svg`, "utf8"));
      expect(readFileSync(`public/branding/nexora-access-stacked-${theme}.svg`, "utf8")).toContain('viewBox="0 0 306 184"');
    }
    expect(readFileSync("public/branding/nexora-monochrome.svg", "utf8")).toContain("#063e29");
    const generator = readFileSync("scripts/generate-brand-assets.mjs", "utf8");
    expect(generator).toContain("renderInstallIcon(size)");
    expect(generator).not.toContain("const side = 192");
    expect(readFileSync("src/components/shared/brand-logo.tsx", "utf8")).toContain("image/svg+xml");
  }, 30_000);

  it("generates PNGs in the actual pnpm build and dev scripts", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    expect(pkg.scripts.build).toContain("node scripts/generate-brand-assets.mjs && vite build");
    expect(pkg.scripts.dev).toContain("node scripts/generate-brand-assets.mjs && vite");
  });

  it("uses real transparent PNGs for browser tabs rather than SVG", () => {
    const html = readFileSync("index.html", "utf8");
    expect(html).toContain('rel="icon" type="image/png" sizes="32x32"');
    expect(html).toContain('rel="icon" type="image/png" sizes="48x48"');
    expect(html).not.toContain('rel="icon" type="image/svg+xml"');
  });

  it("describes the app as Nexora and keeps the 512px icon maskable", () => {
    const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
    expect(manifest.name).toContain("Nexora");
    expect(manifest.short_name).toBe("Nexora");
    expect(manifest.id).toBe("/");
    expect(manifest.start_url).toBe("/panel");
    expect(manifest.icons).toEqual(expect.arrayContaining([
      expect.objectContaining({ src: "/icons/icon-192.png?v=ribbon-hd-20261211", sizes: "192x192", type: "image/png" }),
      expect.objectContaining({ src: "/icons/icon-512.png?v=ribbon-hd-20261211", sizes: "512x512", type: "image/png" }),
      expect.objectContaining({ src: "/icons/icon-maskable-512.png?v=ribbon-hd-20261211", sizes: "512x512", purpose: "maskable" }),
    ]));
  });
});
