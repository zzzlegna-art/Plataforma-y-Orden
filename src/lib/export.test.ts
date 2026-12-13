// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { jsPDF } from "jspdf";

import { dibujarEncabezado, exportPdf, subtituloDocumentoSinMarcaDuplicada, exportCompanyName, exportExcel, exportOrderSerialRelationPdf, exportPedidosHistorialExcel, exportProductCatalogExcel, exportProductCatalogPdf, normalizeCatalogText, tituloDocumentoSinMarcaDuplicada, splitCatalogLines, posicionesFichaCatalogo, normalizeCatalogFeatureLabel, normalizeCatalogPdfText } from "./export";

const ONE_PIXEL_JPEG =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD6pooooA//2Q==";

describe("PDF de relación de seriales", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalCreateObjectURL) {
      Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreateObjectURL });
    } else {
      Reflect.deleteProperty(URL, "createObjectURL");
    }
    if (originalRevokeObjectURL) {
      Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectURL });
    } else {
      Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("genera la relación de seriales con metadatos del pedido y descarga el PDF", () => {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: () => "blob:serial-relation-test",
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    const doc = exportOrderSerialRelationPdf({
      orderCode: "PED-001",
      companyName: "NEXORA",
      customer: "Cliente de prueba",
      orderDate: "25 oct 2026",
      filename: "pedido-ped-001-seriales.pdf",
      lines: [
        {
          reference: "iPhone 18 Pro Max 256 GB",
          condition: "nuevo",
          quantity: 2,
          serials: ["000000006520990", "000000004102691"],
        },
        {
          reference: "Repuesto de prueba",
          condition: "nuevo",
          quantity: 1,
          serials: [],
          requiresSerial: false,
        },
      ],
    });

    expect(doc.getNumberOfPages()).toBeGreaterThan(0);
    const pdfText = doc.output();
    expect(pdfText).toContain("iPhone 18 Pro Max 256 GB");
    expect(pdfText).toContain("000000006520990");
    expect(pdfText).toContain("000000004102691");
    expect(pdfText).toContain("PED-001");
    expect(pdfText).toContain("/Subtype /Image"); // Logo oficial incrustado en el archivo, sin red.
    expect(pdfText).toContain("NEXORA");
    expect(pdfText).toContain("Página 1 de 1");
  });

  it("divide grandes cantidades de IMEI en páginas legibles sin omitir seriales", () => {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: () => "blob:serial-relation-many-test",
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    const serials = Array.from({ length: 420 }, (_, index) => String(100000000000000 + index));
    const doc = exportOrderSerialRelationPdf({
      orderCode: "PED-MULTI",
      companyName: "NEXORA",
      customer: "Cliente de prueba",
      orderDate: "25 oct 2026",
      filename: "pedido-multi-seriales.pdf",
      lines: [{ reference: "iPhone de prueba", condition: "nuevo", quantity: serials.length, serials }],
    });

    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    const pdfText = doc.output();
    expect(pdfText).toContain(serials[0]);
    expect(pdfText).toContain(serials[serials.length - 1]);
    expect(pdfText).toContain("/Subtype /Image");
    expect((pdfText.match(/NEXORA/g) ?? []).length).toBeGreaterThanOrEqual(doc.getNumberOfPages());
    expect(pdfText).toContain(`Página 1 de ${doc.getNumberOfPages()}`);
  });
});

describe("membrete común de PDF", () => {
  it.each(["portrait", "landscape"] as const)(
    "coloca la marca arriba, título a la izquierda y fecha a la derecha en A4 %s",
    (orientation) => {
      const doc = new jsPDF({ orientation, unit: "pt", format: "a4" });
      const textSpy = vi.spyOn(doc, "text");
      const imageSpy = vi.spyOn(doc, "addImage");
      dibujarEncabezado(
        doc,
        "Catálogo de productos — Nexora",
        "NEXORA · Generado el 26 oct 2026, 07:31 p.m. · 1 registro",
      );

      const logoCall = imageSpy.mock.calls[0];
      expect(logoCall?.[1]).toBe("PNG");
      const logoY = Number(logoCall?.[3]);
      const logoHeight = Number(logoCall?.[5]);
      expect(logoY).toBe(5);
      expect(logoY + logoHeight).toBeLessThan(48);

      const titleCall = textSpy.mock.calls.find(
        (args) => Array.isArray(args[0]) && args[0].join(" ").includes("Catálogo de productos"),
      );
      const subtitleCall = textSpy.mock.calls.find(
        (args) => Array.isArray(args[0]) && args[0].join(" ").includes("Generado el 26 oct"),
      );
      expect(titleCall).toBeDefined();
      expect(subtitleCall).toBeDefined();
      expect(titleCall?.[1]).toBe(24);
      expect(subtitleCall?.[1]).toBeCloseTo(doc.internal.pageSize.getWidth() - 24, 2);
      expect(titleCall?.[3]).toEqual(expect.objectContaining({ lineHeightFactor: 1.12 }));
      expect(subtitleCall?.[3]).toEqual(expect.objectContaining({ align: "right" }));
      expect((titleCall?.[0] as string[]).join(" ")).not.toContain("Nexora");
      expect((subtitleCall?.[0] as string[]).join(" ")).not.toContain("NEXORA");
      expect(Number(titleCall?.[2])).toBeGreaterThan(logoY);
      expect(Number(subtitleCall?.[2])).toBeLessThan(82);
    },
  );

  it("solo retira la marca del subtítulo cuando se repite al comienzo", () => {
    expect(subtituloDocumentoSinMarcaDuplicada("NEXORA · Generado el 26 oct")).toBe("Generado el 26 oct");
    expect(subtituloDocumentoSinMarcaDuplicada("Nexora — Pedido 123")).toBe("Pedido 123");
    expect(subtituloDocumentoSinMarcaDuplicada("Empresa del Norte · Pedido 123")).toBe("Empresa del Norte · Pedido 123");
  });
});

describe("identidad de exportaciones", () => {
  it("no repite la marca en el título cuando el PNG ya dice Nexora", () => {
    expect(tituloDocumentoSinMarcaDuplicada("Catálogo de productos — Nexora")).toBe("Catálogo de productos");
    expect(tituloDocumentoSinMarcaDuplicada("Inventario - NEXORA")).toBe("Inventario");
    expect(tituloDocumentoSinMarcaDuplicada("Relación de seriales – nexora  ")).toBe("Relación de seriales");
    expect(tituloDocumentoSinMarcaDuplicada("Facturas comerciales")).toBe("Facturas comerciales");
    expect(tituloDocumentoSinMarcaDuplicada("Catálogo — Otra empresa")).toBe("Catálogo — Otra empresa");
  });

  it("usa Nexora cuando el nombre de empresa es genérico", () => {
    expect(exportCompanyName(" Mi Empresa ")).toBe("NEXORA");
    expect(exportCompanyName("My Company")).toBe("NEXORA");
    expect(exportCompanyName("")).toBe("NEXORA");
    expect(exportCompanyName("Tecnología del Norte")).toBe("Tecnología del Norte");
  });
});

describe("geometría de fichas del catálogo", () => {
  it.each([
    [1, 1, 0], [1, 2, 0], [2, 2, 2], [2, 1, 1],
  ] as const)("nunca coloca características encima de nombre, SKU o descripción (%i/%i/%i)", (titles, metadata, descriptions) => {
    const p = posicionesFichaCatalogo(titles, metadata, descriptions);
    const lastNameBaseline = p.titleBaseline + (titles - 1) * 15;
    const lastMetaBaseline = p.metadataBaseline + (metadata - 1) * 10.8;
    const lastDescriptionBaseline = descriptions
      ? p.descriptionBaseline + (descriptions - 1) * 10.8
      : lastMetaBaseline;
    expect(p.metadataBaseline - lastNameBaseline).toBeGreaterThan(12);
    expect(p.featuresLabelY - lastMetaBaseline).toBeGreaterThan(12);
    expect(p.featuresLabelY - lastDescriptionBaseline).toBeGreaterThan(12);
    expect(p.firstFeatureY - p.featuresLabelY).toBeCloseTo(13, 5);
    expect(p.introEndY).toBeLessThan(p.featuresLabelY);
  });
});

describe("fichas técnicas de relojes", () => {
  it("repara conectividad con letras separadas y conserva acrónimos", () => {
    const raw = "C o n e c t i v i d a d: W i F i 4, B l u e t o o t h 5 . 3; N F C; G P S o G P S + C e l l u l a r s e g ú n v a r i a n t e";
    const clean = normalizeCatalogText(raw);
    expect(clean).toContain("Conectividad:");
    expect(normalizeCatalogText("C\u200D o\u200D n\u200D e\u200D c\u200D t\u200D i\u200D v\u200D i\u200D d\u200D a\u200D d")).toBe("Conectividad");
    expect(clean).toContain("Wi-Fi 4");
    expect(clean).toContain("Bluetooth 5.3");
    expect(clean).toContain("GPS o GPS");
    expect(clean).toContain("Cellular según variante");
    expect(clean).not.toMatch(/(?:[A-Za-z] ){4,}[A-Za-z]/);
  });

  it("ubica dos relojes con características extensas en una misma página A4", async () => {
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:watches-catalog-test" });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    const makeFeatures = () => [
      { label: "Almacenamiento", value: "64 GB" },
      { label: "Pantalla", value: "Pantalla Retina OLED siempre activa, 42 mm, resolución 374 x 446 px" },
      { label: "Procesador", value: "Apple S10 de doble núcleo y Neural Engine de 4 núcleos" },
      { label: "Resistencia", value: "Resistencia al agua hasta 50 m; protección contra polvo IP6X" },
      { label: "C o n e c t i v i d a d", value: "W i F i 4, B l u e t o o t h 5 . 3; N F C; G P S o G P S + C e l l u l a r s e g ú n v a r i a n t e" },
      { label: "Compatibilidad", value: "iPhone 11 o posterior con iOS 26 o posterior" },
      { label: "Sensores", value: "Frecuencia cardíaca eléctrica y óptica, oxígeno en sangre, temperatura, brújula, altímetro, acelerómetro, giroscopio, luz ambiental, profundímetro y temperatura del agua" },
    ];
    const doc = await exportProductCatalogPdf({
      title: "Catálogo de productos",
      subtitle: "2 registros",
      filename: "catalogo-relojes.pdf",
      products: [
        { name: "Watch Serie 11 - 42", sku: "WASE11-42", brand: "Apple", productType: "Relojes", features: makeFeatures() },
        { name: "Watch Serie 11 - 46", sku: "WASE11-46", brand: "Apple", productType: "Relojes", features: makeFeatures() },
      ],
      includeStock: false,
      labels: {
        image: "Imagen", openImage: "Abrir imagen", product: "Producto",
        reference: "SKU", brand: "Marca", productType: "Tipo de producto",
        description: "Descripción", features: "Características del equipo",
stock: "Existencias", noDescription: "Sin descripción",
        noFeatures: "Sin características", imageUnavailable: "Sin imagen",
        moreFeatures: (count) => "+" + count + " características",
      },
    });
    expect(doc.getNumberOfPages()).toBe(1);
    const pdf = doc.output();
    expect(pdf).toContain("WASE11-42");
    expect(pdf).toContain("WASE11-46");
    expect(pdf).toContain("Sensores");
    expect(pdf).toContain("Conectividad");
  });
});

describe("codificación de textos técnicos en PDF del inventario", () => {
  const WATCH_CONNECTIVITY = "Wi\u2011Fi 4, Bluetooth 5.3, NFC; GPS o GPS + Cellular según variante.";
  const PHONE_CONNECTIVITY = "5G, Wi\u2011Fi 6, Bluetooth 5.0, NFC, Lightning";

  it("reemplaza solo para PDF el guion inseparable que separaba las letras", () => {
    expect(normalizeCatalogPdfText("Conectividad: " + WATCH_CONNECTIVITY))
      .toBe("Conectividad: Wi-Fi 4, Bluetooth 5.3, NFC; GPS o GPS + Cellular según variante.");
    expect(normalizeCatalogPdfText(PHONE_CONNECTIVITY))
      .toBe("5G, Wi-Fi 6, Bluetooth 5.0, NFC, Lightning");
    expect(normalizeCatalogPdfText("SpO\u2082 y pantalla 374 \u00D7 446 px"))
      .toBe("SpO2 y pantalla 374 × 446 px");
    expect(normalizeCatalogPdfText("eSIM / Bluetooth")).toBe("eSIM / Bluetooth");
  });

  it.each([
    ["reloj", "Conectividad: " + WATCH_CONNECTIVITY],
    ["celular", "Conectividad: " + PHONE_CONNECTIVITY],
    ["especificación larga", "Conectividad: " + WATCH_CONNECTIVITY.repeat(7)],
    ["texto sin espacios", "Conectividad: " + "MUYLARGASINESESPACIOS".repeat(25)],
  ])("envuelve %s sin superar el ancho ni enviar Unicode incompatible a Helvetica", (_label, value) => {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const maxWidth = 380;
    const lines = splitCatalogLines(doc, value, maxWidth, 10000);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("")).not.toContain("\u2011");
    for (const line of lines) {
      expect([...line].every((char) => (char.codePointAt(0) ?? 0) <= 255)).toBe(true);
      expect(doc.getTextWidth(line)).toBeLessThanOrEqual(maxWidth + 0.05);
    }
    // Prueba también el motor que realmente serializa el PDF.
    doc.text(lines, 100, 200, { lineHeightFactor: 1.24 });
    expect(doc.output()).toContain("Conectividad");
  });

  it("exporta relojes y celulares con Wi-Fi Unicode sin desbordar ni alterar sus datos", async () => {
    const items = [
      { name: "Watch Serie 11 - 42", sku: "WASE11-42", brand: "Apple", productType: "Relojes",
        features: [
          { label: "Almacenamiento", value: "64 GB" },
          { label: "Conectividad", value: WATCH_CONNECTIVITY },
          { label: "Sensores", value: "Frecuencia cardíaca, oxígeno en sangre y brújula" },
        ] },
      { name: "iPhone 12 128 GB", sku: "IP12-128", brand: "Apple", productType: "Celulares",
        features: [{ label: "Conectividad", value: PHONE_CONNECTIVITY }] },
    ];
    const doc = await exportProductCatalogPdf({
      title: "Catálogo de productos", subtitle: "2 registros",
      filename: "catalogo-regresion-wifi.pdf",
      products: items, includeStock: false,
      labels: {
        image: "Imagen", openImage: "Abrir imagen", product: "Producto",
        reference: "SKU", brand: "Marca", productType: "Tipo de producto",
        description: "Descripción", features: "Características del equipo",
stock: "Existencias", noDescription: "Sin descripción",
        noFeatures: "Sin características", imageUnavailable: "Sin imagen",
        moreFeatures: (count) => "+" + count + " características",
      },
    });
    const pdf = doc.output();
    expect(pdf).toContain("Wi-Fi 4");
    expect(pdf).toContain("Wi-Fi 6");
    expect(pdf).toContain("WASE11-42");
    expect(pdf).toContain("IP12-128");
    expect(items[0].features[1].value).toContain("\u2011"); // Sin modificar el inventario.
  });
});

describe("ajuste seguro de texto técnico en PDF", () => {
  it("no permite que conectividad y otros textos largos sobresalgan de la tarjeta", () => {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const maxWidth = 300;
    const text = "Conectividad: Wi-Fi 4, Bluetooth 5.3, NFC, GPS o GPS + Cellular " +
      "y compatibilidad con más funciones y referencias técnicas extremadamente largas " +
      "SINESPACIOSPARAPROBARUNAPALABRATANLARGAQUENOCABENINGUNACOLUMNAA4";
    const lines = splitCatalogLines(doc, text, maxWidth, 8);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.length).toBeLessThanOrEqual(8);
    lines.forEach((line) => expect(doc.getTextWidth(line)).toBeLessThanOrEqual(maxWidth + 0.01));
  });
});

describe("catálogo PDF compacto para lotes", () => {
  it("normaliza las etiquetas con letras sueltas sin cambiar las siglas", () => {
    expect(normalizeCatalogFeatureLabel("C o n e c t i v i d a d")).toBe("Conectividad");
    expect(normalizeCatalogFeatureLabel("C o m p a t i b i l i d a d")).toBe("Compatibilidad");
    expect(normalizeCatalogFeatureLabel("Memoria RAM")).toBe("Memoria RAM");
  });

  it("permite cuatro referencias breves por página sin omitir sus detalles", async () => {
    const doc = await exportProductCatalogPdf({
      title: "Catálogo de productos",
      subtitle: "4 registros",
      filename: "catalogo-compacto-cuatro.pdf",
      products: Array.from({ length: 4 }, (_, i) => ({
        name: "iPhone de prueba " + (i + 1),
        sku: "IPH-" + (i + 1),
        brand: "Apple",
        productType: "Celulares",
        features: [
          { label: "Almacenamiento", value: "128 GB" },
          { label: "RAM", value: "4 GB" },
          { label: "Procesador", value: "Apple A14" },
          { label: "Cámaras", value: "12 MP" },
          { label: "Conectividad", value: "5G, Wi-Fi 6, Bluetooth 5.0" },
          { label: "Compatibilidad", value: "nano SIM + eSIM" },
        ],
      })),
      includeStock: false,
      labels: {
        image: "Imagen", openImage: "Abrir imagen", product: "Producto",
        reference: "SKU", brand: "Marca", productType: "Tipo de producto",
        description: "Descripción", features: "Características del equipo",
stock: "Existencias", noDescription: "Sin descripción",
        noFeatures: "Sin características", imageUnavailable: "Sin imagen",
        moreFeatures: (count) => "+" + count + " características",
      },
    });
    expect(doc.getNumberOfPages()).toBe(1);
    const pdf = doc.output();
    expect(pdf).toContain("IPH-1");
    expect(pdf).toContain("IPH-4");
    expect(pdf).toContain("Conectividad");
  });
});

describe("catálogo PDF con fichas como la referencia AirPods", () => {
  it("mantiene foto a la izquierda y todas las características a la derecha sin resumir", async () => {
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:airpods-pdf-test" });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    const doc = await exportProductCatalogPdf({
      title: "Catálogo de productos",
      subtitle: "3 registros",
      filename: "airpods-catalogo-test.pdf",
      products: Array.from({ length: 3 }, (_, i) => ({
        name: "Airpods 4 " + (i + 1),
        sku: "AI4-" + (i + 1),
        brand: "Apple",
        productType: "Audífonos",
        features: [
          { label: "Procesador", value: "Chip H2 para audífonos" },
          { label: "Resistencia", value: "IP54: resistente al polvo, agua y sudor" },
          { label: "Conectividad", value: "Bluetooth 5.3" },
          { label: "Compatibilidad", value: "iPhone, iPad, Mac, Apple Watch y Apple TV compatibles; Bluetooth en otros equipos con funciones limitadas" },
          { label: "Autonomía", value: "Hasta 5 horas por carga; hasta 30 horas con el estuche USB-C" },
          { label: "Sensores", value: "2 micrófonos beamforming, micrófono interno, sensor óptico de uso, acelerómetros de movimiento y voz, sensor de fuerza" },
          { label: "Aislación de sonido", value: "Sin cancelación activa de ruido, aislamiento pasivo" },
        ],
      })),
      includeStock: false,
      labels: {
        image: "Imagen", openImage: "Abrir imagen", product: "Producto",
        reference: "SKU", brand: "Marca", productType: "Tipo de producto",
        description: "Descripción", features: "Características del equipo",
stock: "Existencias", noDescription: "Sin descripción",
        noFeatures: "Sin características", imageUnavailable: "Sin imagen",
        moreFeatures: (count) => "+" + count + " características",
      },
    });
    expect(doc.getNumberOfPages()).toBe(1);
    const pdf = doc.output();
    expect(pdf).toContain("Airpods 4");
    expect(pdf).toContain("AI4-1");
    expect(pdf).toContain("AI4-3");
    expect(pdf).toContain("Bluetooth 5.3");
    expect(pdf).toContain("Aislación de sonido");
    expect(pdf).not.toContain("características más");
  });

  it("continúa una ficha muy extensa en otra hoja sin perder la última especificación", async () => {
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:catalogo-largo" });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    const doc = await exportProductCatalogPdf({
      title: "Catálogo de productos",
      subtitle: "1 registro",
      filename: "catalogo-largo.pdf",
      products: [{
        name: "Equipo con especificaciones extensas",
        sku: "EXT-001",
        brand: "Apple",
        productType: "Accesorios",
        features: [
          ...Array.from({ length: 70 }, (_, index) => ({
            label: "Detalle " + index,
            value: "Referencia técnica detallada con capacidad y compatibilidad",
          })),
          { label: "Característica final", value: "Comprobado" },
        ],
      }],
      includeStock: true,
      labels: {
        image: "Imagen", openImage: "Abrir imagen", product: "Producto",
        reference: "SKU", brand: "Marca", productType: "Tipo de producto",
        description: "Descripción", features: "Características del equipo",
stock: "Existencias", noDescription: "Sin descripción",
        noFeatures: "Sin características", imageUnavailable: "Sin imagen",
        moreFeatures: (count) => "+" + count + " características",
      },
    });
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    const pdf = doc.output();
    expect(pdf).toContain("Detalle 0");
    expect(pdf).toContain("Detalle 69");
    expect(pdf).toContain("Característica final");
    expect(pdf).toContain("Existencias");
  });
});

describe("catálogo PDF legible", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalCreateObjectURL) {
      Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreateObjectURL });
    } else {
      Reflect.deleteProperty(URL, "createObjectURL");
    }
    if (originalRevokeObjectURL) {
      Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectURL });
    } else {
      Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("coloca varias fichas compactas en una página sin desperdiciar espacio bajo la foto", async () => {
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:catalog-compact-test" });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    const doc = await exportProductCatalogPdf({
      title: "Catálogo de productos",
      subtitle: "3 registros",
      filename: "catalogo-compacto.pdf",
      products: Array.from({ length: 3 }, (_, index) => ({
        name: "iPad A16 128 GB " + (index + 1),
        sku: "A16-128-" + index,
        brand: "Apple",
        productType: "Tablets",
        features: [
          { label: "Almacenamiento", value: "128 GB" },
          { label: "Memoria RAM", value: "6 GB" },
          { label: "Procesador", value: "Apple A16" },
          { label: "Conectividad", value: "Wi-Fi 6 y Bluetooth 5.3" },
          { label: "Compatibilidad", value: "Apple Pencil USB-C" },
        ],
      })),
      includeStock: false,
      labels: {
        image: "Imagen", openImage: "Abrir imagen", product: "Producto",
        reference: "SKU", brand: "Marca", productType: "Tipo de producto",
        description: "Descripción", features: "Características del equipo",
stock: "Existencias", noDescription: "Sin descripción",
        noFeatures: "Sin características", imageUnavailable: "Sin imagen",
        moreFeatures: (count) => "+" + count + " características",
      },
    });
    expect(doc.getNumberOfPages()).toBe(1);
    const pdf = doc.output();
    expect(pdf).toContain("A16-128-0");
    expect(pdf).toContain("A16-128-2");
    expect(pdf).toContain("Almacenamiento");
    expect(pdf).toContain("Compatibilidad");
  });

  it("conserva datos y reparte fichas con varias características entre páginas", async () => {
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:catalog-pdf-test" });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    const doc = await exportProductCatalogPdf({
      title: "Catálogo de productos — Nexora",
      subtitle: "10 registros",
      filename: "catalogo-test.pdf",
      products: Array.from({ length: 10 }, (_, i) => ({
        name: "Tablet para prueba " + (i + 1),
        sku: "SKU-PRUEBA-" + (i + 1),
        brand: "Apple",
        productType: "Tablets",
        description: "Equipo con pantalla brillante y conectividad de última generación.",
        stock: 5,
        features: Array.from({ length: 8 }, (_, j) => ({
          label: "Característica " + (j + 1),
          value: "Detalle técnico completo de referencia y compatibilidad para la ficha comercial.",
        })),
      })),
      includeStock: true,
      labels: {
        image: "Imagen", openImage: "Abrir imagen", product: "Producto",
        reference: "SKU", brand: "Marca", productType: "Tipo de producto",
        description: "Descripción", features: "Características técnicas",
stock: "Existencias", noDescription: "Sin descripción",
        noFeatures: "Sin características", imageUnavailable: "Sin imagen",
        moreFeatures: (count) => "+" + count + " características",
      },
    });

    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    const pdf = doc.output();
    expect(pdf).toContain("SKU-PRUEBA-1");
    expect(pdf).toContain("SKU-PRUEBA-10");
    expect(pdf).toContain("Catálogo de productos");
    expect(pdf).toContain("Página 1 de " + doc.getNumberOfPages());
    expect(pdf).toContain("/Subtype /Image");
  });
});

describe("normalización de texto del catálogo", () => {
  it("repara letras separadas sin pegar las palabras de conectividad", () => {
    expect(normalizeCatalogText(
      "C o n e c t i v i d a d: 5G, Bluetooth 5.3; 5G y e S I M s o l o e n l a v e r s i ó n W i F i + C e l l u l a r",
    )).toBe("Conectividad: 5G, Bluetooth 5.3; 5G y eSIM solo en la versión Wi-Fi + Cellular");
  });

  it("conserva espacios entre nombres de producto y corrige puntuación", () => {
    expect(normalizeCatalogText(
      "C o m p a t i b i l i d a d: A p p l e P e n c i l ( U S B C ); A p p l e P e n c i l d e 1 a g e n e r a c i ó n c o n a d a p t a d o r",
    )).toBe("Compatibilidad: Apple Pencil (USB-C); Apple Pencil de 1a generación con adaptador");
  });

  it("reconstruye especificaciones completas con siglas, unidades y palabras contiguas", () => {
    expect(normalizeCatalogText(
      "C o n e c t i v i d a d: 5 G 4 G L T E, W i F i 6, B l u e t o o t h 5 . 0, N F C, L i g h t n i n g",
    )).toBe("Conectividad: 5G 4G LTE, Wi-Fi 6, Bluetooth 5.0, NFC, Lightning");

    expect(normalizeCatalogText(
      "C o m p a t i b i l i d a d: D u a l S I M: n a n o S I M + e S I M; l a v a r i a n t e r e g i o n a l p u e d e c a m b i a r",
    )).toBe("Compatibilidad: Dual SIM: nano SIM + eSIM; la variante regional puede cambiar");
  });

  it("corrige las características del catálogo aunque incluyan separadores Unicode invisibles", () => {
    expect(normalizeCatalogText(
      "C\u200B o n e c t i v i d a d: 5 G, W i F i 6, B l u e t o o t h 5 . 0, N F C, L i g h t n i n g",
    )).toBe("Conectividad: 5G, Wi-Fi 6, Bluetooth 5.0, NFC, Lightning");

    expect(normalizeCatalogText(
      "C o m p a t i b i l i d a d: D u a l S I M: n a n o S I M + e S I M o D u a l e S I M, s e g ú n r e g i ó n",
    )).toBe("Compatibilidad: Dual SIM: nano SIM + eSIM o Dual eSIM, según región");
  });
});

describe("exportExcel con miniaturas", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    if (originalCreateObjectURL) {
      Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreateObjectURL });
    } else {
      Reflect.deleteProperty(URL, "createObjectURL");
    }
    if (originalRevokeObjectURL) {
      Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectURL });
    } else {
      Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });


  it("exporta la cuadrícula completa y añade bordes automáticos a las filas nuevas sin macros", async () => {
    let downloadedBlob: Blob | undefined;
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: (blob: Blob) => { downloadedBlob = blob; return "blob:emerald-grid"; } });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    vi.useFakeTimers();
    exportExcel({ filename: "emerald.xlsx", sheets: [{
      name: "Garantías", title: "Garantías — Nexora", subtitle: "1 registro",
      columns: ["Código", "Serial / IMEI", "Producto", "Estado"],
      rows: [["GAR-001", "000000000012345", "", "Recibido"]],
    }] });
    const archive = unzipSync(new Uint8Array(await downloadedBlob!.arrayBuffer()));
    const sheet = strFromU8(archive["xl/worksheets/sheet1.xml"]);
    const styles = strFromU8(archive["xl/styles.xml"]);
    expect(sheet).toContain('sqref="A5:D1048576"');
    expect(sheet).toContain("LEN(A5)&gt;0");
    expect(sheet).toMatch(/<c\b[^>]*r="C5"[^>]*s="\d+"/);
    expect(sheet).toContain("000000000012345");
    expect(sheet).toContain('ySplit="4"');
    expect(styles).toMatch(/<dxf><border><left style="thin">/);
    for (const side of ["left", "right", "top", "bottom"]) expect(styles).toContain("<" + side + ' style="thin">');
    expect(styles).toContain("115E3A");
    expect(archive["xl/media/image1.png"]).toBeDefined();
    expect(strFromU8(archive["xl/drawings/drawing1.xml"])).toContain("rIdBrand");
    expect(Object.keys(archive).some(path => /vbaProject/.test(path))).toBe(false);
    vi.runOnlyPendingTimers();
  });

  it("congela título y encabezados en exportaciones Excel tabulares", async () => {
    let downloadedBlob: Blob | undefined;
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: (blob: Blob) => {
        downloadedBlob = blob;
        return "blob:catalog-table-test";
      },
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    vi.useFakeTimers();

    exportExcel({
      filename: "table-test.xlsx",
      sheets: [{
        name: "Inventario",
        title: "Inventario Nexora",
        subtitle: "1 registro",
        columns: ["SKU", "Producto"],
        rows: [["SKU-001", "iPhone de prueba"]],
      }],
    });

    expect(downloadedBlob).toBeDefined();
    const archive = unzipSync(new Uint8Array(await downloadedBlob!.arrayBuffer()));
    const worksheetXml = strFromU8(archive["xl/worksheets/sheet1.xml"]);
    expect(worksheetXml).toContain('ySplit="4"');
    expect(worksheetXml).toContain('topLeftCell="A5"');
    vi.runOnlyPendingTimers();
  });

  it("exporta el historial agrupado sin depender de una variable sheets inexistente", async () => {
    let downloadedBlob: Blob | undefined;
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: (blob: Blob) => {
        downloadedBlob = blob;
        return "blob:history-test";
      },
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    vi.useFakeTimers();

    exportPedidosHistorialExcel({
      title: "Historial de pedidos — NEXORA",
      subtitle: "1 pedido",
      filename: "historial-test.xlsx",
      pedidos: [{
        code: "PED-001",
        cliente: "Cliente de prueba",
        fecha: "19 oct 2026",
        lineas: [{
          referencia: "iPhone de prueba",
          cantidad: 2,
          seriales: ["IMEI-001", "IMEI-002"],
        }],
      }],
      labels: { referencia: "Referencia", cantidad: "Cantidad", seriales: "IMEI" },
    });

    expect(downloadedBlob).toBeDefined();
    const archive = unzipSync(new Uint8Array(await downloadedBlob!.arrayBuffer()));
    const worksheetXml = strFromU8(archive["xl/worksheets/sheet1.xml"]);
    expect(worksheetXml).toContain('ySplit="2"');
    const workbookXml = Object.entries(archive)
      .filter(([path]) => path.startsWith("xl/"))
      .map(([, bytes]) => strFromU8(bytes))
      .join("");
    expect(workbookXml).toContain("Cliente de prueba");
    expect(workbookXml).toContain("iPhone de prueba");
    vi.runOnlyPendingTimers();
  });

  it("descarga el catálogo aunque falle la carga de todas las miniaturas y conserva sus enlaces", async () => {
    let downloadedBlob: Blob | undefined;
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: (blob: Blob) => {
        downloadedBlob = blob;
        return "blob:catalog-fallback-test";
      },
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Image proxy unavailable"));

    const imageUrl = "https://ivholkjldntrmagcmogh.supabase.co/storage/v1/object/public/product-images/test.png";
    await exportProductCatalogExcel({
      title: "Catálogo Nexora",
      subtitle: "1 producto",
      filename: "catalog-fallback-test.xlsx",
      products: [{
        name: "Producto de prueba",
        sku: "SKU-001",
        brand: "Nexora",
        productType: "Accesorios",
        imageUrl,
        description: "Descripción completa del producto",
        features: [{ label: "Color", value: "Negro" }, { label: "Memoria", value: "128 GB" }],
      }],
      includeStock: true,
      labels: {
        image: "Imagen",
        openImage: "Abrir imagen",
        product: "Producto",
        reference: "Referencia",
        brand: "Marca",
        productType: "Tipo de producto",
        description: "Descripción",
        features: "Características",
stock: "Existencias",
        noDescription: "Sin descripción",
        noFeatures: "Sin características",
        imageUnavailable: "Imagen no disponible",
        moreFeatures: (count) => `+${count} más`,
      },
    });

    expect(downloadedBlob).toBeDefined();
    const archive = unzipSync(new Uint8Array(await downloadedBlob!.arrayBuffer()));
    const workbookContent = Object.entries(archive)
      .filter(([path]) => path.startsWith("xl/"))
      .map(([, bytes]) => strFromU8(bytes))
      .join("");
    expect(workbookContent).toContain("Producto de prueba");
    expect(workbookContent).toContain("Descripción completa del producto");
    expect(workbookContent).toContain("Memoria: 128 GB");
    expect(workbookContent).toContain("Abrir imagen");
    expect(workbookContent).toContain(imageUrl);
  });

  it("incluye las imágenes en el archivo XLSX cuando la hoja tiene una columna de miniaturas", async () => {
    let downloadedBlob: Blob | undefined;
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: (blob: Blob) => {
        downloadedBlob = blob;
        return "blob:catalog-test";
      },
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    vi.useFakeTimers();

    exportExcel({
      filename: "catalog-test.xlsx",
      sheets: [{
        name: "Catálogo",
        title: "Catálogo de prueba",
        subtitle: "Prueba de imágenes",
        columns: ["Imagen", "SKU"],
        rows: [["", "SKU-001"], ["", "SKU-002"]],
        imageColumn: 0,
        imageDataUrls: [ONE_PIXEL_JPEG, ONE_PIXEL_JPEG],
        imageColumnWidth: 14,
        imageSizePx: 72,
        columnWidths: [16, 15],
        rowHeights: [68, 68],
        freezeRows: 4,
      }],
    });

    expect(downloadedBlob).toBeDefined();
    const archive = unzipSync(new Uint8Array(await downloadedBlob!.arrayBuffer()));
    expect(archive["xl/media/image1.jpeg"]).toBeDefined();
    expect(archive["xl/drawings/drawing1.xml"]).toBeDefined();
    const drawingXml = strFromU8(archive["xl/drawings/drawing1.xml"]);
    expect(drawingXml.match(/<xdr:twoCellAnchor editAs="twoCell">/g)).toHaveLength(2);
    expect(drawingXml).toContain("<xdr:row>4</xdr:row>");
    expect(drawingXml).toContain("<xdr:row>5</xdr:row>");
    expect(drawingXml).not.toContain("oneCellAnchor");
    expect(strFromU8(archive["xl/worksheets/sheet1.xml"])).toContain("<drawing r:id=");
    expect(strFromU8(archive["xl/worksheets/_rels/sheet1.xml.rels"])).toContain(
      "/relationships/drawing",
    );
    vi.runOnlyPendingTimers();
  });
});

describe("PDF Emerald · tablas abiertas", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it.each([4, 9])("conserva encabezados, última fila y paginación con %i columnas", (columns) => {
    class ReportURL extends URL {}
    Object.defineProperties(ReportURL, {
      createObjectURL: { configurable: true, writable: true, value: () => "blob:report-test" },
      revokeObjectURL: { configurable: true, writable: true, value: () => undefined },
    });
    vi.stubGlobal("URL", ReportURL);
    const head = Array.from({ length: columns }, (_, i) => "Columna " + (i + 1));
    const body = Array.from({ length: 100 }, (_, row) => Array.from({ length: columns }, (_, col) => col === 0 ? "REF-" + (row + 1) : col === 1 ? "Producto " + (row + 1) : row));
    const doc = exportPdf({ title: "Reporte", subtitle: "100 registros", head, body, filename: "prueba.pdf", highlightColumns: [0] });
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    const pdf = doc.output();
    expect(pdf).toContain("REF-1");
    expect(pdf).toContain("REF-100");
    expect(pdf).toContain("Columna " + columns);
    expect(pdf).toContain("Página 1 de " + doc.getNumberOfPages());
    expect(doc.internal.pageSize.getWidth() > doc.internal.pageSize.getHeight()).toBe(columns > 6);
  });
});
