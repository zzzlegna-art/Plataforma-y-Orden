import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ArrowLeft, Plus, Check, ShoppingCart, Trash2, Package, ScanLine, Smartphone, Tablet, Watch, Headphones, Settings, Search, Layers3, UserRound, Speaker } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { OptionSelect } from "@/components/shared/option-select";
import { ConditionBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRunAction } from "@/hooks/use-run-action";
import { useStore } from "@/hooks/use-store";
import { useApp } from "@/hooks/use-app";
import { useOrderCapture } from "@/hooks/use-order-capture";
import { isNormalOrderCapture, type NormalOrderCapture } from "@/lib/order-recovery";
import { createOrder, condicionParaProducto, type PedidoLineaInput } from "@/lib/actions/orders";
import type { CustomerCategoriaMayorista, ProductCategory, UnitCondition } from "@/lib/types";
import { compararProductos } from "@/lib/product-order";
import { etiquetaTipoProducto, TIPOS_SIN_CONDICION, tiposProductoOrdenados } from "@/lib/products";
import { SEARCH_INPUT_PROPS } from "@/lib/search-input";
import { cn } from "@/lib/utils";
import "./nuevo-pedido-premium.css";
import "./nuevo-pedido-visual-v2.css";
import "./nuevo-pedido-emerald.css";

const categoryIcons: Record<string, typeof Package> = { celular: Smartphone, tablet: Tablet, reloj: Watch, audifono: Headphones, repuesto: Settings, parlante: Speaker };

type ProductMiniThumbProps = {
  imageUrl?: string;
  name: string;
  className?: string;
};

/** Miniatura compartida por el catálogo de referencias y el resumen del pedido. */
const ProductMiniThumb = ({ imageUrl, name, className }: ProductMiniThumbProps) => {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <div
      className={cn(
        "grid h-[4.5rem] w-[4.5rem] shrink-0 place-items-center overflow-hidden rounded-xl border bg-background text-muted-foreground",
        className,
      )}
    >
      {imageUrl && !imageFailed ? (
        <img
          src={imageUrl}
          alt={name}
          loading="lazy"
          decoding="async"
          onError={() => setImageFailed(true)}
          className="h-full w-full object-contain p-1"
        />
      ) : (
        <Package aria-hidden="true" className="h-5 w-5" />
      )}
    </div>
  );
};

/** Creación de pedidos a clientes mayoristas por referencias y cantidades. */
const NuevoPedidoEditor = () => {
  const { t } = useTranslation();
  const { db } = useStore();
  const runAction = useRunAction();
  const navigate = useNavigate();

  const app = useApp();
  const capture = useOrderCapture(app.user?.id, "order", (): NormalOrderCapture => ({ customerId: "", lines: [] }), isNormalOrderCapture);
  const { customerId, lines: lineas } = capture.data;
  const existing = db.orders.find(o => o.id === capture.orderId);
  const setCustomerId = (value: string | ((previous: string) => string)) => {
    if (creandoRef.current || existing) return;
    const current = capture.latest();
    capture.write({ ...current, customerId: typeof value === "function" ? value(current.customerId) : value });
  };
  const [categoria, setCategoria] = useState<ProductCategory>("celular");
  const [condicion, setCondicion] = useState<UnitCondition>("nuevo");
  const [busqueda, setBusqueda] = useState("");
  const setLineas = (value: NormalOrderCapture["lines"] | ((previous: NormalOrderCapture["lines"]) => NormalOrderCapture["lines"])) => {
    if (creandoRef.current || existing) return;
    const current = capture.latest();
    capture.write({ ...current, lines: typeof value === "function" ? value(current.lines) : value });
  };
  // Mientras se escribe la cantidad a mano, se guarda el texto tal cual (puede estar vacío o
  // fuera de rango a medio escribir) para no interrumpir al usuario; se ajusta al salir del
  // campo o al pulsar Enter.
  const [cantidadEnEdicion, setCantidadEnEdicion] = useState<Record<string, string>>({});
  const [creando, setCreando] = useState(false);
  const creandoRef = useRef(false);
  // Por defecto no se muestran las referencias agotadas (sin unidades disponibles).
  const [soloConStock, setSoloConStock] = useState(true);
  // Familia/modelo elegido para acortar la lista ("" = todas).
  const [familia, setFamilia] = useState("");
  const [vistaMovil, setVistaMovil] = useState<"catalogo" | "pedido">("catalogo");

  const [clienteFiltro, setClienteFiltro] = useState<CustomerCategoriaMayorista | undefined>(undefined);
  const mayoristas = db.customers
    .filter((c) => c.isActive)
    .filter((c) => {
      if (!clienteFiltro) return true;
      const propia = c.categoriaMayorista ?? "ambos";
      return propia === clienteFiltro || propia === "ambos";
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const cliente = mayoristas.find((c) => c.id === customerId);

  const enPedidoActivo = (unitId: string) =>
    db.orderItemUnits.some((row) => {
      if (row.unitId !== unitId) return false;
      const item = db.orderItems.find((i) => i.id === row.orderItemId);
      const order = item ? db.orders.find((o) => o.id === item.orderId) : undefined;
      return order && (order.status === "en_preparacion" || order.status === "preparado");
    });

  const disponiblesDe = (productId: string, cond: UnitCondition | undefined, color?: string) =>
    db.units.filter(
      (unit) =>
        unit.productId === productId &&
        // en_bodega y en_local: ambos están "disponibles para venta" según su propia
        // definición (ver UnitStatus en types.ts). Antes solo se contaba en_bodega, así que
        // un equipo que volvía de garantía a en_local quedaba invisible para pedidos.
        (unit.status === "en_bodega" || unit.status === "en_local") &&
        !enPedidoActivo(unit.id) &&
        (cond ? unit.condition === cond : true) &&
        (!color || !unit.color || unit.color.toLocaleLowerCase("es") === color.toLocaleLowerCase("es")),
    ).length;

  const categorias = useMemo(
    () =>
      tiposProductoOrdenados(db).map((tipo) => ({
        value: tipo.key,
        label: etiquetaTipoProducto(t, tipo),
        condicionVisible: !TIPOS_SIN_CONDICION.has(tipo.key),
      })),
    [db, t],
  );

  const condicionVisible = () => {
    const cat = categorias.find((c) => c.value === categoria);
    return cat?.condicionVisible ?? false;
  };

  const referencias = useMemo(() => {
    const needle = busqueda.trim().toLowerCase();
    const cond = condicionVisible() ? condicion : undefined;
    return db.products
      .filter((p) => p.isActive)
      .filter((p) => (p.categoria ?? "celular") === categoria || (p.categoria === "tablet" && categoria === "celular"))
      .filter(
        (p) =>
          !needle ||
          p.name.toLowerCase().includes(needle) ||
          (p.sku ?? "").toLowerCase().includes(needle),
      )
      .map((p) => ({ product: p, disponibles: disponiblesDe(p.id, cond) }))
      .sort((a, b) => compararProductos(a.product, b.product));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, categoria, condicion, busqueda, lineas]);

  const condicionDe = (product: { categoria?: ProductCategory }) =>
    condicionVisible() ? condicion : condicionParaProducto(product.categoria);
  const cantidadEnPedido = (product: { id: string; categoria?: ProductCategory }) =>
    lineas.find((l) => l.productId === product.id && l.condition === condicionDe(product))?.quantity ?? 0;

  // Familia de un producto: su nombre sin la marca, hasta el primer número ("iPhone 12 Pro 128 GB"
  // -> "iPhone 12"). Sirve para ofrecer fichas por modelo y no mostrar todo de una vez.
  const marcas = useMemo(() => new Set(db.brands.map((b) => b.name.toLowerCase())), [db.brands]);
  const familiaDe = (name: string) => {
    const palabras = name.trim().split(/\s+/);
    let inicio = 0;
    while (inicio < palabras.length - 1 && marcas.has(palabras[inicio].toLowerCase())) inicio += 1;
    const resto = palabras.slice(inicio);
    const numero = resto.findIndex((palabra) => /\d/.test(palabra));
    const largo = numero >= 0 ? numero + 1 : Math.min(2, resto.length);
    const etiqueta = resto.slice(0, Math.max(largo, 1)).join(" ");
    return { clave: etiqueta.toLowerCase(), etiqueta };
  };

  const buscando = busqueda.trim() !== "";
  // Lo agotado se oculta (salvo lo que ya está en el pedido, para no perderlo de vista).
  const sinAgotados = referencias.filter(
    (r) => !soloConStock || r.disponibles > 0 || cantidadEnPedido(r.product) > 0,
  );
  const familias = (() => {
    const mapa = new Map<string, { etiqueta: string; cantidad: number }>();
    for (const r of sinAgotados) {
      const f = familiaDe(r.product.name);
      const actual = mapa.get(f.clave);
      if (actual) actual.cantidad += 1;
      else mapa.set(f.clave, { etiqueta: f.etiqueta, cantidad: 1 });
    }
    return [...mapa.entries()].map(([clave, datos]) => ({ clave, ...datos }));
  })();
  // Buscar siempre mira todas las familias; las fichas solo acortan la lista sin búsqueda.
  const familiaActiva = !buscando && familias.some((f) => f.clave === familia) ? familia : "";
  const lista = familiaActiva
    ? sinAgotados.filter((r) => familiaDe(r.product.name).clave === familiaActiva)
    : sinAgotados;

  const clienteCompatible = () => {
    if (!cliente || !cliente.categoriaMayorista) return true;
    // "categoria" es el filtro elegido para buscar referencias (Celulares/Repuestos/...), no
    // el de un producto ya elegido: se mira a qué grupo mayorista pertenece ese tipo.
    const grupo = db.productTypes.find((tipo) => tipo.key === categoria)?.mayoristaGroup ?? "celulares";
    if (grupo === "repuestos") return cliente.categoriaMayorista === "repuestos" || cliente.categoriaMayorista === "ambos";
    return cliente.categoriaMayorista === "celulares" || cliente.categoriaMayorista === "ambos";
  };

  const agregar = (productId: string) => {
    const product = db.products.find((p) => p.id === productId);
    if (!product) return;
    const cond = condicionVisible() ? condicion : condicionParaProducto(product.categoria);
    // La referencia entra al pedido SIN color: se puede escoger aquí o al serializar.
    const color: string | undefined = undefined;
    const ocupado = lineas.filter((l) => l.productId === productId && l.condition === cond)
      .reduce((n,l) => n + l.quantity, 0);
    if (ocupado >= disponiblesDe(productId, cond)) {
      toast.error("No hay más IMEI disponibles para esta referencia.");
      return;
    }
    setLineas((previous) => {
      const existente = previous.find((l) => l.productId === productId && l.condition === cond && l.color === color);
      if (existente) {
        return previous.map((l) =>
          l === existente ? { ...l, quantity: l.quantity + 1 } : l,
        );
      }
      return [...previous, { productId, quantity: 1, condition: cond, color }];
    });
  };

  type LineaBorrador = (typeof lineas)[number];
  const claveLinea = (l: LineaBorrador) => `${l.productId}-${l.condition}-${l.color ?? ""}`;
  const maximoParaLinea = (linea: LineaBorrador, color = linea.color) => {
    const total = disponiblesDe(linea.productId, linea.condition);
    const usadoEnOtrasLineas = lineas.filter((l) => l !== linea &&
      l.productId === linea.productId && l.condition === linea.condition)
      .reduce((sum,l) => sum + l.quantity, 0);
    return Math.max(0, Math.min(disponiblesDe(linea.productId, linea.condition, color), total - usadoEnOtrasLineas));
  };
  const cambiarCantidad = (linea: LineaBorrador, delta: number) =>
    setLineas((prev) => prev.map((l) => l === linea
      ? { ...l, quantity: Math.max(0, Math.min(l.quantity + delta, maximoParaLinea(linea))) }
      : l).filter((l) => l.quantity > 0));
  const fijarCantidad = (linea: LineaBorrador, valor: number) => {
    const disponibles = maximoParaLinea(linea);
    const cantidad = Math.min(Math.max(Math.round(valor) || 1, 1), Math.max(disponibles, 1));
    setLineas((prev) => prev.map((l) => l === linea ? { ...l, quantity: cantidad } : l));
  };
  const cambiarColor = (linea: LineaBorrador, color: string) => {
    if (lineas.some((l) => l !== linea && l.productId === linea.productId && l.condition === linea.condition && l.color === color)) {
      toast.error("Ya agregaste ese color al pedido."); return;
    }
    const stock = maximoParaLinea(linea, color);
    if (!stock) { toast.error("No hay unidades disponibles de ese color."); return; }
    setLineas((prev) => prev.map((l) => l === linea ? {...l, color, quantity: Math.min(l.quantity, stock)} : l));
  };
  const agregarOtroColor = (linea: LineaBorrador) => {
    const product = db.products.find((p) => p.id === linea.productId);
    const siguiente = product?.colorVariants?.find((v) =>
      !lineas.some((l) => l.productId === linea.productId && l.condition === linea.condition && l.color === v.color) &&
      disponiblesDe(linea.productId, linea.condition, v.color) > 0,
    );
    if (!siguiente || lineas.filter((l) => l.productId === linea.productId &&
      l.condition === linea.condition).reduce((sum,l) => sum + l.quantity, 0) >=
      disponiblesDe(linea.productId, linea.condition)) {
      toast.error("No quedan unidades disponibles para agregar otro color."); return;
    }
    setLineas((prev) => [...prev, {productId:linea.productId,condition:linea.condition,color:siguiente.color,quantity:1}]);
  };

  const totalReferencias = lineas.reduce((sum, l) => sum + l.quantity, 0);
  const referenciasDistintas = new Set(lineas.map(l => l.productId)).size;
  const vaciarPedido = () => {
    if (creandoRef.current) return;
    setLineas([]);
    setCantidadEnEdicion({});
  };

  const confirmar = async () => {
    // El ref se bloquea al instante, antes del siguiente render de React.
    if (creandoRef.current || existing) return;
    const prepared = capture.prepare(capture.latest());
    if (!prepared) { toast.error("No se pudo proteger el borrador local. Revisa el almacenamiento antes de confirmar."); return; }
    creandoRef.current = true;
    setCreando(true);
    try {
      const submitted = capture.latest();
      const lineasPedido: PedidoLineaInput[] = submitted.lines.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        condition: l.condition,
        color: l.color,
      }));
      const order = await runAction(
        (db2, actor) => createOrder(db2, actor, { customerId: submitted.customerId, lineas: lineasPedido, recoveryOrderId: prepared.orderId }),
        { success: "order.created", weighty: true, key: "pedido-nuevo-confirmar", deferOptimistic: true },
      );
      if (order) { capture.clear(prepared.revision, true); navigate(`/pedidos/${order.id}`); }
    } finally {
      creandoRef.current = false;
      setCreando(false);
    }
  };

  return (
    <>
      <div className="nx-order-builder nx-order-builder-compact nx-order-builder-emerald flex min-h-0 flex-col gap-3 stagger lg:h-[calc(100dvh-11.5rem)] lg:min-h-[34rem]" data-mobile-cart={lineas.length > 0 && vistaMovil === "catalogo"}>
        {capture.status === "unavailable" && <p role="alert" className="text-xs text-destructive">Autoguardado no disponible. Revisa el almacenamiento antes de confirmar.</p>}
        {capture.status === "restored" && !existing && <p role="status" className="text-xs text-primary">Captura local recuperada. Revisa las cantidades antes de confirmar.</p>}
        {existing && <div className="text-sm flex flex-wrap items-center gap-2"><span>Este borrador corresponde a un pedido existente.</span><Button asChild variant="outline" size="sm"><Link to={`/pedidos/${existing.id}`}>Abrir {existing.code}</Link></Button><Button variant="ghost" size="sm" onClick={() => { try { if(app.leerOperacionPendiente?.()) { toast.error("Verifica primero la operación pendiente."); return; } } catch { return; } const revision=capture.revision(); if(revision) capture.clear(revision,true); }}>Cerrar copia local</Button></div>}
        <Button variant="ghost" size="sm" asChild className="nx-builder-back w-fit">
          <Link to="/pedidos">
            <ArrowLeft />
            {t("order.backToList")}
          </Link>
        </Button>

        <header className="nx-builder-heading">
          <div className="nx-builder-heading-title">
            <span className="nx-builder-heading-icon"><ShoppingCart aria-hidden="true" /></span>
            <div className="min-w-0">
              <h1>{t("order.createTitle")}</h1>
              <p>{t("order.mayoristaSubtitle")}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link to="/pedidos/rapido"><ScanLine /> Pedido rápido por IMEI</Link>
          </Button>
        </header>

        <nav className="nx-order-steps" aria-label="Progreso de creación de pedido">
          {[
            { number: "01", title: "Cliente", hint: "Selecciona el destinatario", done: Boolean(cliente), active: !cliente },
            { number: "02", title: "Referencias", hint: "Añade los productos", done: lineas.length > 0, active: Boolean(cliente) && lineas.length === 0 },
            { number: "03", title: "Confirmación", hint: "Revisa y crea el pedido", done: false, active: Boolean(cliente) && lineas.length > 0 },
          ].map((step) => (
            <div key={step.number} className="nx-order-step" data-active={step.active} data-complete={step.done} aria-current={step.active ? "step" : undefined}>
              <span className="nx-order-step-marker" aria-hidden="true">
                {step.done ? <Check className="h-4 w-4" /> : step.number}
              </span>
              <div className="nx-order-step-copy">
                <strong>{step.title}</strong>
                <span className="sr-only">{step.hint}</span>
              </div>
            </div>
          ))}
        </nav>

        <section className="nx-order-customer shrink-0 space-y-2">
          <div className="nx-builder-customer-row grid items-start gap-3 md:grid-cols-[auto_minmax(0,1fr)] md:items-center">
            <div className="nx-builder-customer-filters space-y-2">
              <Label>{t("order.customer")}</Label>
              <div className="flex flex-wrap gap-2">
                {([undefined, "celulares", "repuestos", "ambos"] as const).map((opcion) => (
                  <Button
                    key={opcion ?? "todos"}
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-pressed={clienteFiltro === opcion}
                    aria-label={opcion ? t("order.customerFilterAria", { categoria: t(`customerCat.${opcion}Corto`) }) : t("order.customerFilterAriaAll")}
                    onClick={() => {
                      setClienteFiltro(opcion);
                      // El cliente elegido puede quedar fuera del nuevo filtro; se limpia para no
                      // dejar seleccionado a alguien que ya no se ve en la lista.
                      setCustomerId((actual) => {
                        const sigueVisible = db.customers.some((c) => {
                          if (c.id !== actual) return false;
                          if (!opcion) return true;
                          const propia = c.categoriaMayorista ?? "ambos";
                          return propia === opcion || propia === "ambos";
                        });
                        return sigueVisible ? actual : "";
                      });
                    }}
                  >
                    {opcion ? t(`customerCat.${opcion}Corto`) : t("customer.filterAll")}
                  </Button>
                ))}
              </div>
            </div>
            <div className="nx-builder-customer-select"><UserRound aria-hidden="true" />
            <OptionSelect
              triggerClassName="nx-builder-customer-trigger"
              className="nx-emerald-dialog"
              value={customerId}
              onChange={setCustomerId}
              options={mayoristas.map((c) => ({
                value: c.id,
                label: `${c.name}${c.categoriaMayorista ? ` · ${t(`customerCat.${c.categoriaMayorista}`)}` : ""}`,
              }))}
              placeholder={t("order.selectCustomer")}
              emptyLabel={t("order.selectCustomer")}
            />
            </div>
          </div>

        </section>

        <div className="nx-builder-mobile-switch grid grid-cols-2 gap-2 lg:hidden" role="group" aria-label="Vista del pedido">
          <Button type="button" size="sm" aria-pressed={vistaMovil === "catalogo"} variant={vistaMovil === "catalogo" ? "default" : "outline"} onClick={() => setVistaMovil("catalogo")}><Package /> Catálogo</Button>
          <Button type="button" size="sm" aria-pressed={vistaMovil === "pedido"} variant={vistaMovil === "pedido" ? "default" : "outline"} onClick={() => setVistaMovil("pedido")}><ShoppingCart /> Pedido ({totalReferencias})</Button>
        </div>

        <section className="nx-order-workspace grid min-h-0 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1.55fr)_minmax(19rem,.85fr)] lg:grid-rows-1 lg:overflow-hidden">
          <div className={cn("nx-order-catalog flex min-h-0 flex-col rounded-xl border bg-card p-3 shadow-sm lg:overflow-hidden", vistaMovil === "catalogo" ? "flex" : "hidden", "lg:flex")}>
            <div className="nx-order-catalog-head mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{t("order.browseTitle")}</h3>
              <span className="font-tabular text-xs text-muted-foreground">
                {t("order.refsShown", { count: lista.length })}
              </span>
            </div>
          <div className="nx-order-catalog-categories mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-3">
            <div className="nx-builder-category-tabs flex flex-wrap gap-2">
              {categorias.map((cat) => {
                const CategoryIcon = categoryIcons[cat.value] ?? Package;
                return <Button
                  key={cat.value}
                  variant="ghost"
                  aria-pressed={categoria === cat.value}
                  size="sm"
                  onClick={() => {
                    setCategoria(cat.value);
                    setCondicion("nuevo");
                    setFamilia("");
                  }}
                >
                  <CategoryIcon aria-hidden="true" />{cat.label}
                </Button>;
              })}
            </div>

            {condicionVisible() ? (
              <div className="nx-builder-condition flex gap-1">
                {(["nuevo", "seminuevo"] as UnitCondition[]).map((value) => (
                  <Button
                    key={value}
                    variant="ghost"
                    aria-pressed={condicion === value}
                    size="sm"
                    className="h-7 px-3"
                    onClick={() => setCondicion(value)}
                  >
                    {t(`condition.${value}`)}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="nx-order-catalog-search mt-4 mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="nx-builder-search-field"><Search aria-hidden="true" />
            <Input
              {...SEARCH_INPUT_PROPS}
              value={busqueda}
              placeholder={t("product.searchPlaceholder")}
              onChange={(event) => setBusqueda(event.target.value)}
              onKeyDown={(event) => {
                // Enter agrega la referencia cuando la búsqueda deja una sola.
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                const unica = lista.length === 1 ? lista[0] : undefined;
                if (unica && cliente && clienteCompatible() && unica.disponibles > 0) {
                  agregar(unica.product.id);
                }
              }}
            />
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-pressed={soloConStock}
              className="h-10 shrink-0"
              onClick={() => setSoloConStock((previous) => !previous)}
            >
              {soloConStock ? <Check /> : null}
              {t("order.soloConStock")}
            </Button>
          </div>

          {cliente && !clienteCompatible() ? (
            <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
              {t("order.clienteCategoriaIncompatible")}
            </p>
          ) : null}

            {!buscando && familias.length > 1 ? (
              <div className="nx-builder-families flex gap-2 overflow-x-auto pb-2">
                {[{ clave: "", etiqueta: t("order.familyAll"), cantidad: sinAgotados.length }, ...familias].map(
                  (f) => (
                    <button
                      key={f.clave || "todas"}
                      type="button"
                      aria-pressed={familiaActiva === f.clave}
                      onClick={() => setFamilia(f.clave)}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        familiaActiva === f.clave
                          ? "bg-primary/10 text-primary"
                          : "text-muted-foreground hover:bg-muted",
                      )}
                    >
                      {f.etiqueta}
                      <span
                        className={cn(
                          "font-tabular text-[10px]",
                          familiaActiva === f.clave ? "text-primary" : "text-muted-foreground",
                        )}
                      >
                        {f.cantidad}
                      </span>
                    </button>
                  ),
                )}
              </div>
            ) : null}

            {lista.length === 0 ? (
              <div className="rounded-md border border-dashed px-3 py-8 text-center">
                <p className="text-sm font-medium">{t("order.noRefsMatch")}</p>
                <p className="mt-1 text-xs text-muted-foreground">{t("order.noRefsMatchHint")}</p>
              </div>
            ) : (
              <ul className="nx-order-product-grid grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] content-start gap-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
                {lista.map(({ product, disponibles }) => {
                  const enPedido = lineas.filter(l=>l.productId===product.id && l.condition===condicionDe(product)).reduce((sum,l)=>sum+l.quantity,0);
                  return (
                    <li
                      key={product.id}
                      data-in-order={enPedido > 0}
                      className={cn(
                        "flex min-w-0 items-center gap-2.5 p-2 transition-colors motion-reduce:transition-none",
                        disponibles === 0 && "opacity-60",
                      )}
                    >
                      <ProductMiniThumb imageUrl={product.imageUrl} name={product.name} className="h-14 w-14 rounded-lg" />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 break-normal text-sm font-semibold leading-snug" title={product.name}>{product.name}</p>
                         <p className="font-tabular truncate text-xs text-muted-foreground">{product.sku}</p>
                        <div className="nx-builder-product-meta">{condicionVisible() && <span className="nx-builder-condition-text"><span aria-hidden="true" />{t(`condition.${condicionDe(product)}`)}</span>}<p className="nx-builder-stock"><Layers3 aria-hidden="true" />{t("order.availableInBodega", { count: disponibles })}</p></div>
                        {enPedido > 0 ? (
                          <span className="nx-builder-in-order font-tabular mt-0.5 inline-flex text-[11px] font-semibold text-primary">
                            <Check aria-hidden="true" />{t("order.inOrder", { count: enPedido })}
                          </span>
                        ) : null}
                      </div>
                      <Button
                        type="button"
                        size="icon"
                        className="h-9 w-9 shrink-0"
                        variant="outline"
                        aria-label={t("order.addToOrder", { name: product.name })}
                        disabled={!cliente || !clienteCompatible() || disponibles === 0}
                        onClick={() => agregar(product.id)}
                      >
                        <Plus />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div
            id="pedido-actual"
            className={cn("nx-order-summary flex h-[calc(100dvh-20rem)] min-h-[18rem] flex-col rounded-xl border bg-card p-3 shadow-sm lg:h-full lg:overflow-hidden", vistaMovil === "pedido" ? "flex" : "hidden", "lg:flex")}
          >
            <div className="nx-order-summary-head mb-3 flex shrink-0 items-center justify-between gap-2">
              <h3 className="nx-builder-cart-title text-sm font-semibold">
              <ShoppingCart aria-hidden="true" />{t("order.currentOrder")}
              </h3>
              <span className="nx-builder-cart-count"><Layers3 aria-hidden="true" />{t("order.referencesCount", { count: totalReferencias })} · {referenciasDistintas} {referenciasDistintas === 1 ? "referencia" : "referencias"}</span>
              <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs lg:hidden" onClick={() => setVistaMovil("catalogo")}><ArrowLeft /> Catálogo</Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {lineas.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                  {t("order.noReferences")}
                </p>
              ) : (
                <ul className="space-y-2">
                  {lineas.map((linea) => {
                    const product = db.products.find((p) => p.id === linea.productId);
                    const disponibles = disponiblesDe(linea.productId, linea.condition, linea.color);
                    return (
                      <li key={claveLinea(linea)} className="nx-order-summary-item">
                        <div className="nx-builder-line-main flex items-start gap-3">
                          <ProductMiniThumb
                            imageUrl={product?.imageUrl}
                            name={product?.name ?? "Producto"}
                            className="h-12 w-12 rounded-lg"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 text-sm font-medium">{product?.name ?? "Producto"}</p>
                            <div className="mt-1">
                              <ConditionBadge condition={linea.condition} />
                            </div>
                            <p className="nx-builder-stock mt-1 text-xs text-muted-foreground">
                              <Layers3 aria-hidden="true" />{t("order.stockOf", { available: disponibles })}
                            </p>
                          </div>
                        </div>
                        {(product?.colorVariants?.length ?? 0) > 0 ? (
                          <div className="nx-builder-line-colors">
                            <Label className="text-xs" title="También puedes elegirlo al serializar.">Color (opcional)</Label>
                            <OptionSelect className="nx-emerald-dialog" value={linea.color || undefined}
                              onChange={(value) => cambiarColor(linea, value)}
                              options={(product?.colorVariants ?? []).map((v) => ({
                                value: v.color, label: v.color,
                              }))}
                              placeholder="Seleccionar color" triggerClassName="nx-builder-color-select" />
                            <Button size="sm" variant="ghost" type="button" onClick={() => agregarOtroColor(linea)}>
                              <Plus className="h-3.5 w-3.5" /> Otro color de esta referencia
                            </Button>
                          </div>
                        ) : null}
                        <div className="nx-builder-quantity mt-2 flex items-center justify-end gap-1">
                          <Button type="button" size="icon" variant="outline" className="h-7 w-7"
                            disabled={linea.quantity <= 1} onClick={() => cambiarCantidad(linea, -1)}>
                            −
                          </Button>
                          <Input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            aria-label={t("order.quantity")}
                            className="font-tabular h-7 w-14 px-1 text-center text-sm"
                            value={cantidadEnEdicion[claveLinea(linea)] ?? String(linea.quantity)}
                            onChange={(event) => {
                              // Solo dígitos; se permite dejarlo vacío mientras se escribe.
                              const limpio = event.target.value.replace(/[^0-9]/g, "");
                              setCantidadEnEdicion((previous) => ({
                                ...previous,
                                [claveLinea(linea)]: limpio,
                              }));
                            }}
                            onBlur={() => {
                              const clave = claveLinea(linea);
                              fijarCantidad(linea, Number(cantidadEnEdicion[clave] ?? linea.quantity));
                              setCantidadEnEdicion((previous) => {
                                const { [clave]: _omitido, ...resto } = previous;
                                return resto;
                              });
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") event.currentTarget.blur();
                            }}
                          />
                          <Button type="button" size="icon" variant="outline" className="h-7 w-7"
                            disabled={linea.quantity >= maximoParaLinea(linea)} onClick={() => cambiarCantidad(linea, 1)}>
                            +
                          </Button>
                          <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive"
                            aria-label={t("order.removeReference", { defaultValue: "Quitar referencia" })}
                            onClick={() => setLineas((previous) => previous.filter((l) => l !== linea))}>
                            <Trash2 />
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="nx-builder-actions">
              <ConfirmDialog contentClassName="nx-emerald-dialog" destructive title="Vaciar pedido" description="Se quitarán todas las referencias de este pedido sin confirmar. El cliente seleccionado se conservará y no se modificará el inventario." confirmLabel="Vaciar referencias" onConfirm={vaciarPedido} trigger={<Button type="button" variant="outline" disabled={creando || lineas.length===0} className="nx-builder-clear"><Trash2 aria-hidden="true" /> Vaciar pedido</Button>} />
            <Button
              type="button"
              className="nx-order-submit w-full shrink-0"
              loading={creando}
              disabled={!customerId || lineas.length === 0 || !clienteCompatible() || Boolean(existing)}
              onClick={() => void confirmar()}
            >
              <Check />
              {t("order.confirmOrder")}
            </Button>
            </div>
          </div>
        </section>
      </div>

      {/* Celular: barra fija con el total para ir al pedido sin buscarlo al final de la lista. */}
      {lineas.length > 0 && vistaMovil === "catalogo" ? (
        <div className="nx-builder-mobile-cart fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 lg:hidden">
          <Button
            type="button"
            className="nx-builder-cart-open w-full justify-between shadow-elegant"
            onClick={() => setVistaMovil("pedido")}
          >
            <span className="flex items-center gap-2">
              <ShoppingCart />
              {t("order.referencesCount", { count: totalReferencias })}
            </span>
            <span>{t("order.viewOrder")}</span>
          </Button>
        </div>
      ) : null}
    </>
  );
};

const NuevoPedido = () => { const { user } = useApp(); return <NuevoPedidoEditor key={user?.id ?? "no-user"}/>; };
export default NuevoPedido;
