import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScanLine, SlidersHorizontal, ChevronDown, X } from "lucide-react";
import { Link } from "react-router-dom";

import { CopySerialButton } from "@/components/shared/copy-serial-button";
import { DataTable } from "@/components/shared/data-table";
import { ProductThumbnail } from "@/components/shared/product-thumbnail";
import { PageHeader } from "@/components/shared/page-header";
import { OptionSelect } from "@/components/shared/option-select";
import { SearchField } from "@/components/shared/search-field";
import { SerialScanInput } from "@/components/shared/serial-scan-input";
import { ConditionBadge, UnitStatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useStore } from "@/hooks/use-store";
import { formatDate } from "@/lib/format";
import { findUnitBySerial, getActiveOrderByUnit, getUnitRows, type UnitRow } from "@/lib/selectors";
import { ordenarProductos } from "@/lib/product-order";
import { UnitDetailSheet } from "./UnitDetailSheet";
import "./unidades-compact.css";
import { inventoryProductPhoto, imageForVariant, normalizeColorName } from "@/lib/product-color-photos";

const STATUSES = [
  "en_bodega",
  "en_local",
  "vendido",
  "en_reparacion",
  "defectuoso",
  "en_transito",
  "entregado_garantia",
  "liberado",
] as const;

/** Inventario de unidades físicas identificadas por serial/IMEI. */
const Unidades = ({ embedded = false }: { embedded?: boolean }) => {
  const { t } = useTranslation();
  const { db } = useStore();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("");
  const [condition, setCondition] = useState<string>("");
  const [productId, setProductId] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [controlFiltro, setControlFiltro] = useState<"todos" | "duplicados" | "antiguos">("todos");
  const [diasMinimos, setDiasMinimos] = useState(60);
  const [mostrarFiltrosAvanzados, setMostrarFiltrosAvanzados] = useState(false);
  const pedidosActivos = useMemo(() => getActiveOrderByUnit(db),
    [db.orders, db.orderItems, db.orderItemUnits]);
  const estadoComercial = (row: UnitRow) => {
    const order = pedidosActivos.get(row.unit.id);
    return order ? <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
      En pedido · <Link to={`/pedidos/${order.id}`} className="underline underline-offset-2">{order.code}</Link>
    </span> : <UnitStatusBadge status={row.unit.status} />;
  };

  const control = useMemo(() => {
    if (!mostrarFiltrosAvanzados && controlFiltro === "todos") return { duplicados: new Set<string>(), antiguos: new Set<string>(), grupos: 0 };
    const grupos = new Map<string, string[]>();
    for (const unit of db.units) {
      const serial = unit.serial.trim().toLocaleUpperCase("es");
      if (!serial) continue;
      const ids = grupos.get(serial);
      if (ids) ids.push(unit.id);
      else grupos.set(serial, [unit.id]);
    }
    const duplicados = new Set([...grupos.values()].filter((ids) => ids.length > 1).flat());
    const ahora = Date.now();
    const antiguos = new Set(db.units.filter((unit) =>
      (unit.status === "en_bodega" || unit.status === "en_local") &&
      Number.isFinite(Date.parse(unit.receivedAt)) &&
      ahora - Date.parse(unit.receivedAt) >= diasMinimos * 86400000,
    ).map((unit) => unit.id));
    return { duplicados, antiguos, grupos: [...grupos.values()].filter((ids) => ids.length > 1).length };
  }, [db.units, diasMinimos, mostrarFiltrosAvanzados, controlFiltro]);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return getUnitRows(db)
      .filter((row) => controlFiltro === "duplicados" ? control.duplicados.has(row.unit.id) : controlFiltro === "antiguos" ? control.antiguos.has(row.unit.id) : true)
      .filter((row) => (status ? row.unit.status === status : true))
      .filter((row) => (condition ? row.unit.condition === condition : true))
      .filter((row) => (productId ? row.unit.productId === productId : true))
      .filter(
        (row) =>
          !needle ||
          row.unit.serial.toLowerCase().includes(needle) ||
          (row.product?.name ?? "").toLowerCase().includes(needle) ||
          (row.product?.sku ?? "").toLowerCase().includes(needle),
      );
  }, [db, search, status, condition, productId, controlFiltro, control]);

  const clearFiltersForExactSerial = () => {
    setStatus("");
    setCondition("");
    setProductId("");
    setControlFiltro("todos");
  };

  const handleSearch = (value: string) => {
    setSearch(value);
    if (value.trim() && findUnitBySerial(db, value.trim())) clearFiltersForExactSerial();
  };

  const handleScan = (serial: string) => {
    const cleaned = serial.trim();
    const unit = findUnitBySerial(db, cleaned);
    setSearch(cleaned);
    clearFiltersForExactSerial();
    if (unit) setSelectedId(unit.id);
  };

  const renderCard = (row: UnitRow) => (
    <div className="nx-unit-mobile-row space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <ProductThumbnail
            src={imageForVariant(inventoryProductPhoto(row.product?.imageUrl, row.product?.colorVariants), row.unit.color ? row.product?.colorVariants?.find(variant => normalizeColorName(variant.color) === normalizeColorName(row.unit.color!)) : undefined)}
            alt={row.product?.name ?? "Referencia"}
            size="md"
            className="rounded-lg border-0 bg-transparent p-0"
          />
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1">
              <p className="font-tabular break-all text-sm font-medium">{row.unit.serial}</p>
              <CopySerialButton serial={row.unit.serial} />
            </div>
            <p className="break-words text-sm font-medium">{row.product?.name ?? "—"}</p>
            {row.product?.sku ? <p className="text-xs text-muted-foreground">{row.product.sku}</p> : null}
          </div>
        </div>
      </div>
      <div className="nx-unit-mobile-meta flex flex-wrap items-center gap-2">
        <ConditionBadge condition={row.unit.condition} />
        {estadoComercial(row)}
        <span className="text-xs text-muted-foreground">
          {formatDate(row.unit.receivedAt)}{row.unit.location ? ` · ${row.unit.location}` : ""}
        </span>
      </div>
    </div>
  );

  return (
    <div className="nx-trace-units nx-units-emerald space-y-5 stagger">
      {!embedded ? <PageHeader title={t("unit.title")} description={t("unit.subtitle")} /> : null}

      <section className="nx-units-tools" aria-label="Búsqueda y filtros de seriales">
        <div className="nx-units-search-grid">
          <div className="min-w-0">
            <h2 className="nx-units-label">{t("common.search")}</h2>
            <SearchField
              value={search}
              onChange={handleSearch}
              placeholder={t("unit.searchPlaceholder")}
            />
          </div>
          <div className="min-w-0">
            <h2 className="nx-units-label">{t("unit.scanTitle")}</h2>
            <SerialScanInput onScan={handleScan} hint="Lector USB, Bluetooth o cámara." />
          </div>
        </div>
        <div className="nx-units-filters">
          <div className="min-w-0">
            <label htmlFor="unit-status-filter" className="nx-units-label">{t("common.status")}</label>
            <select id="unit-status-filter" value={status} onChange={(event) => setStatus(event.target.value)} className="nx-units-select">
              <option value="">Todos los estados</option>
              {STATUSES.map((option) => <option key={option} value={option}>{t(`unitStatus.${option}`)}</option>)}
            </select>
          </div>
          <div className="min-w-0">
            <p className="nx-units-label">{t("unit.condition")}</p>
            <OptionSelect
              className="nx-emerald-dialog nx-serial-select-menu"
              value={condition}
              onChange={setCondition}
              emptyLabel={t("unit.allConditions")}
              options={[
                { value: "nuevo", label: t("condition.nuevo") },
                { value: "seminuevo", label: t("condition.seminuevo") },
              ]}
            />
          </div>
          <div className="min-w-0">
            <p className="nx-units-label">{t("product.title")}</p>
            <OptionSelect
              className="nx-emerald-dialog nx-serial-select-menu"
              value={productId}
              onChange={setProductId}
              emptyLabel={t("product.allProducts")}
              options={ordenarProductos(db.products).map((product) => ({
                value: product.id,
                label: `${product.sku} · ${product.name}`,
              }))}
            />
          </div>
        </div>
        <div className="nx-units-filter-actions">
          <Button type="button" size="sm" variant="ghost" className="nx-units-more" aria-expanded={mostrarFiltrosAvanzados} aria-controls="unit-extra-filters" onClick={() => setMostrarFiltrosAvanzados(value => !value)}>
            <SlidersHorizontal className="h-4 w-4" /> Más filtros
            {controlFiltro !== "todos" ? <span className="text-primary">· Activo</span> : null}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${mostrarFiltrosAvanzados ? "rotate-180" : ""}`} />
          </Button>
          {(status || condition || productId || controlFiltro !== "todos") ? (
            <Button type="button" size="sm" variant="ghost" onClick={clearFiltersForExactSerial}><X className="h-4 w-4" /> Limpiar filtros</Button>
          ) : null}
        </div>
        {mostrarFiltrosAvanzados ? (
          <div id="unit-extra-filters" className="nx-units-extra">
            <div className="min-w-0">
              <label htmlFor="unit-extra-filter" className="nx-units-label">Consulta adicional</label>
              <select id="unit-extra-filter" className="nx-units-select" value={controlFiltro} onChange={(event) => {
                const value = event.target.value;
                if (value === "todos" || value === "duplicados" || value === "antiguos") setControlFiltro(value);
              }}>
                <option value="todos">Todos los equipos</option>
                <option value="duplicados">Seriales duplicados ({control.grupos})</option>
                <option value="antiguos">Equipos sin vender ({control.antiguos.size})</option>
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="antiguedad-inventario" className="nx-units-label">Antigüedad mínima</label>
              <select id="antiguedad-inventario" className="nx-units-select" value={diasMinimos} onChange={(event) => setDiasMinimos(Number(event.target.value))}>
                <option value={30}>30 días</option>
                <option value={60}>60 días</option>
                <option value={90}>90 días</option>
              </select>
            </div>
            <p className="text-xs text-muted-foreground">Antigüedad: equipos disponibles en bodega o local. Estos filtros no modifican inventario.</p>
          </div>
        ) : null}
      </section>

      <div className="nx-units-list-heading">
        <h2>Equipos registrados</h2>
        <span className="text-xs text-muted-foreground tabular-nums">{t("common.resultsCount", { count: rows.length })}</span>
      </div>
      <DataTable<UnitRow>
        className="nx-trace-table nx-units-table"
        rows={rows}
        rowKey={(row) => row.unit.id}
        onRowClick={(row) => setSelectedId(row.unit.id)}
        emptyTitle={t("unit.emptyTitle")}
        emptyDescription={t("unit.emptyDescription")}
        emptyIcon={ScanLine}
        renderCard={renderCard}
        columns={[
          {
            key: "serial",
            header: t("unit.serial"),
            cell: (row) => (
              <span className="inline-flex items-center gap-1">
                <span className="nx-trace-serial-value font-tabular font-medium">{row.unit.serial}</span>
                <CopySerialButton serial={row.unit.serial} />
              </span>
            ),
          },
          {
            key: "product",
            header: t("product.title"),
            cell: (row) => (
              <div className="flex min-w-0 items-center gap-2">
                <ProductThumbnail
                  src={imageForVariant(inventoryProductPhoto(row.product?.imageUrl, row.product?.colorVariants), row.unit.color ? row.product?.colorVariants?.find(variant => normalizeColorName(variant.color) === normalizeColorName(row.unit.color!)) : undefined)}
                  alt={row.product?.name ?? "Referencia"}
                  size="md"
                  className="rounded-lg border-0 bg-transparent p-0"
                />
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold leading-snug">{row.product?.name ?? "—"}</p>
                  <p className="font-tabular mt-0.5 text-xs text-muted-foreground">
                    {row.product?.sku ?? ""}
                  </p>
                </div>
              </div>
            ),
          },
          {
            key: "condition",
            header: t("unit.condition"),
            cell: (row) => <ConditionBadge condition={row.unit.condition} />,
          },
          {
            key: "status",
            header: t("common.status"),
            cell: (row) => estadoComercial(row),
          },
          {
            key: "received",
            header: t("unit.receivedAt"),
            cell: (row) => (
              <span className="text-sm text-muted-foreground">
                {formatDate(row.unit.receivedAt)}
              </span>
            ),
          },
          {
            key: "location",
            header: t("unit.location"),
            cell: (row) => (
              <span className="text-sm text-muted-foreground">{row.unit.location ?? "—"}</span>
            ),
          },
        ]}
      />

      <UnitDetailSheet unitId={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
};

export default Unidades;
