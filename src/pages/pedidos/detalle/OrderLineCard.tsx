import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, ChevronDown, Package, Trash2, X } from "lucide-react";
import { CopySerialButton } from "@/components/shared/copy-serial-button";
import { OptionSelect } from "@/components/shared/option-select";

import { SerialScanInput } from "@/components/shared/serial-scan-input";
import { ConditionBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { OrderLineView } from "@/lib/selectors";
import { variantePorColor } from "@/lib/color-variants";
import { cn } from "@/lib/utils";

/** Tarjeta de progreso de una referencia del pedido: cantidad y serialización. */
export const OrderLineCard = ({
  line,
  editable,
  edicionDespachado,
  onCambiarCantidad,
  onCambiarColor,
  colorEditable = false,
  onSerializar,
  onQuitarSerial,
  onQuitarLinea,
  onAgregarUnidades,
  onQuitarUnidades,
  disponibles,
  destacada = false,
  selectableForSerialPdf = false,
  selectedForSerialPdf = false,
  onToggleSerialPdfSelection,
}: {
  line: OrderLineView;
  editable: boolean;
  edicionDespachado?: boolean;
  onCambiarCantidad: (delta: number) => void;
  onCambiarColor?: (color: string) => void;
  /** Permite corregir el color también si el pedido está preparado, antes de vender. */
  colorEditable?: boolean;
  onSerializar: (serial: string) => void;
  onQuitarSerial: (serial: string) => void;
  onQuitarLinea: () => void;
  onAgregarUnidades?: () => void;
  onQuitarUnidades?: () => void;
  /** Unidades libres en inventario (solo se usa en los repuestos). */
  disponibles?: number;
  /** Resalta la tarjeta: un serial escaneado en otra referencia acaba de caer aquí. */
  destacada?: boolean;
  /** Casilla para incluir esta referencia en el PDF de relación de seriales. */
  selectableForSerialPdf?: boolean;
  selectedForSerialPdf?: boolean;
  onToggleSerialPdfSelection?: (checked: boolean) => void;
}) => {
  const { t } = useTranslation();
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const [showSerials, setShowSerials] = useState(false);
  const serialListId = useId();
  const serialsExpanded = editable || Boolean(edicionDespachado) || showSerials;
  const colorImageUrl = variantePorColor(line.product, line.item.color)?.imageUrl;
  const productImageUrl = colorImageUrl || line.product?.imageUrl;
  const pct = Math.min(100, Math.round((line.serializados / line.item.quantity) * 100));
  const complete = line.serializados >= line.item.quantity;
  // Los repuestos no se escanean: mientras el pedido se prepara se descuentan solos al finalizar.
  const autoRepuesto = line.esRepuesto && editable;

  // El campo para escanear o escribir seriales va arriba, junto a la referencia, para ver cómo
  // sube el contador mientras se agregan, sin bajar hasta el final de la lista.
  const mostrarEscaner = editable && !complete && !line.esRepuesto &&
    (!(line.product?.colorVariants?.length) || Boolean(line.item.color));

  const controles = (
    <div className={cn("flex items-center gap-1", mostrarEscaner && "lg:col-start-3 lg:row-start-1")}>
      {edicionDespachado ? (
        <>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            aria-label={t("order.quitarUnidad")}
            disabled={line.item.quantity === 0}
            onClick={() => onQuitarUnidades?.()}
          >
            −
          </Button>
          <span className="font-tabular w-16 text-center text-sm">
            {line.serializados}/{line.item.quantity}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            aria-label={t("order.agregarUnidad")}
            onClick={() => onAgregarUnidades?.()}
          >
            +
          </Button>
        </>
      ) : editable ? (
        <>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            disabled={line.item.quantity - 1 < line.serializados}
            onClick={() => onCambiarCantidad(-1)}
          >
            −
          </Button>
          <span className="font-tabular w-16 text-center text-sm">
            {autoRepuesto ? line.item.quantity : `${line.serializados}/${line.item.quantity}`}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => onCambiarCantidad(1)}
          >
            +
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-destructive"
            aria-label={t("order.removeLine")}
            disabled={line.serializados > 0}
            onClick={onQuitarLinea}
          >
            <Trash2 />
          </Button>
        </>
      ) : (
        <span className="nx-order-line-count font-tabular text-sm">
          {line.serializados}/{line.item.quantity}
          {complete ? <CheckCircle2 aria-hidden="true" className="nx-order-complete-icon" /> : null}
        </span>
      )}
    </div>
  );

  return (
    <div
      id={`linea-${line.item.id}`}
      data-complete={complete}
      data-highlighted={destacada}
      data-serials-expanded={serialsExpanded}
      className={cn(
        "nx-order-line-card rounded-lg border bg-card p-4 shadow-sm transition-[box-shadow,border-color] duration-300 motion-reduce:transition-none",
        destacada && "border-primary shadow-elegant ring-2 ring-primary/60",
      )}
    >
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-3",
          mostrarEscaner && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]",
        )}
      >
        <div className={cn("flex min-w-0 items-start gap-3", mostrarEscaner && "lg:col-start-1 lg:row-start-1")}>
          {selectableForSerialPdf ? (
            <div className="flex shrink-0 items-start pt-1">
              <Checkbox
                checked={selectedForSerialPdf}
                onCheckedChange={(checked) => onToggleSerialPdfSelection?.(checked === true)}
                aria-label={`Incluir ${line.product?.name ?? "referencia"} en la relación de seriales`}
              />
            </div>
          ) : null}
          <div className="nx-order-line-photo grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border bg-background text-muted-foreground">
            {productImageUrl && failedImageUrl !== productImageUrl ? (
              <img
                key={productImageUrl}
                src={productImageUrl}
                alt={line.product?.name ?? "Producto"}
                loading="lazy"
                decoding="async"
                onError={() => setFailedImageUrl(productImageUrl)}
                className="h-full w-full object-contain p-1"
              />
            ) : (
              <Package aria-hidden="true" className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-semibold">{line.product?.name ?? "—"}</p>
            <p className="font-tabular truncate text-xs text-muted-foreground">
              {line.product?.sku ?? ""}
            </p>
            <div className="mt-1">
              <ConditionBadge condition={line.item.condition ?? "nuevo"} />
            </div>
            {(line.product?.colorVariants?.length ?? 0) > 0 ? (
              <div className="mt-2 max-w-[320px] space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Color del producto</p>
                {colorEditable && onCambiarColor ? (
                  <>
                    <OptionSelect
                      value={line.item.color || undefined}
                      onChange={onCambiarColor}
                      options={(line.product?.colorVariants ?? []).map((variant) => ({
                        value: variant.color,
                        label: variant.color,
                      }))}
                      placeholder="Seleccionar color"
                    />
                  </>
                ) : (
                  <p className="text-sm font-medium">{line.item.color || "Sin asignar"}</p>
                )}
              </div>
            ) : line.item.color ? (
              <p className="mt-1 text-xs text-muted-foreground">Color: {line.item.color}</p>
            ) : null}
            {destacada ? (
              <p className="mt-1.5 animate-pop-in text-xs font-semibold text-primary motion-reduce:animate-none">
                {t("order.serialIncluidoAqui")}
              </p>
            ) : null}
          </div>
        </div>

        {controles}

        {editable && !complete && !line.esRepuesto &&
          (line.product?.colorVariants?.length ?? 0) > 0 && !line.item.color ? (
          <p className="col-span-2 text-xs font-medium text-amber-600 dark:text-amber-400">
            Selecciona el color para habilitar la serialización.
          </p>
        ) : null}
        {mostrarEscaner ? (
          <div className="col-span-2 row-start-2 lg:col-span-1 lg:col-start-2 lg:row-start-1">
            <SerialScanInput
              onScan={onSerializar}
              hint={t("order.scanHint")}
              placeholder={t("order.scanPlaceholder")}
            />
          </div>
        ) : null}
      </div>

      {autoRepuesto ? (
        <div className="mt-3 rounded-md border border-dashed px-2.5 py-2 text-xs text-muted-foreground">
          <p>{t("order.repuestoAuto")}</p>
          {disponibles !== undefined ? (
            <p
              className={cn(
                "font-tabular mt-1 font-medium",
                disponibles >= line.item.quantity ? "text-success" : "text-destructive",
              )}
            >
              {t("order.repuestoStock", { count: disponibles })}
            </p>
          ) : null}
        </div>
      ) : (
        <>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full transition-[width,background-color] duration-500 ease-out motion-reduce:transition-none",
                complete ? "bg-success" : "bg-primary",
              )}
              style={{ width: `${pct}%` }}
            />
          </div>
          <p
            key={complete ? "completa" : "pendiente"}
            className={cn(
              "nx-order-line-status mt-1 animate-fade-in text-xs motion-reduce:animate-none",
              complete ? "font-medium text-success" : "text-muted-foreground",
            )}
          >
            {complete ? <CheckCircle2 aria-hidden="true" className="nx-order-complete-icon" /> : null}
            {complete
              ? t(line.esRepuesto ? "order.repuestoAsignados" : "order.lineComplete")
              : t("order.linePending", { count: line.item.quantity - line.serializados })}
          </p>
        </>
      )}

      {autoRepuesto ? null : line.units.length > 0 ? (
        <>
          <div className="nx-order-serials-heading">
            <span className={cn("nx-order-serials-label", !editable && !edicionDespachado && "nx-order-serials-label-desktop")}>{line.esRepuesto ? "SERIALES VINCULADOS" : "IMEI VINCULADOS"} ({line.units.length})</span>
            {!editable && !edicionDespachado ? <button type="button" className="nx-order-mobile-serial-toggle" aria-expanded={serialsExpanded} aria-controls={serialListId} onClick={() => setShowSerials(value => !value)}>{line.esRepuesto ? "Seriales vinculados" : "IMEI vinculados"} ({line.units.length})<ChevronDown aria-hidden="true" /></button> : null}
          </div>
          <ul id={serialListId} className="nx-order-serial-grid mt-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,16.5rem),1fr))] gap-1.5">
          {line.units.map((unit) => (
            <li
              key={unit.id}
              className="nx-order-imei flex min-w-0 flex-wrap animate-fade-in items-center gap-1.5 py-1 motion-reduce:animate-none"
            >
              <span className="mr-auto min-w-0 break-all font-mono text-[12px] font-medium tabular-nums tracking-tight sm:text-[13px]" title={unit.serial}>{unit.serial}</span>
              <CopySerialButton serial={unit.serial} />
              {editable || edicionDespachado ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-destructive"
                  aria-label={t("order.quitarSerial")}
                  onClick={() => onQuitarSerial(unit.serial)}
                >
                  <X />
                </Button>
              ) : null}
            </li>
          ))}
          </ul>
        </>
      ) : (
        <p className="nx-order-line-empty mt-3 text-xs text-muted-foreground">
          {t("order.noSerials")}
        </p>
      )}
    </div>
  );
};
