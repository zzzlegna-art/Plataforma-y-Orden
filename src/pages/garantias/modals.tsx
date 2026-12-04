import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pencil, Plus, Trash2, Wrench } from "lucide-react";

import { OptionSelect } from "@/components/shared/option-select";
import { ActiveBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePermissions } from "@/hooks/use-permissions";
import { useRunAction } from "@/hooks/use-run-action";
import { useStore } from "@/hooks/use-store";
import {
  actualizarClienteGarantia,
  actualizarMotivoGarantia,
  registrarPagoReembolso,
  clasificarUnidadDevuelta,
  createTecnico,
  deleteTecnico,
  devolverGarantia,
  entregarGarantia,
  garantiaTieneCliente,
  registrarDiagnostico,
  registrarImeiRealGarantia,
  updateTecnico,
} from "@/lib/actions/warranties";
import type { Warranty, WarrantyResolution } from "@/lib/types";
import { cn } from "@/lib/utils";
import { errorDeImei, esCodigoInterno } from "@/lib/imei";

import { ReplacementSerialField } from "./replacement-serial-field";

/** Identifica al regreso de servicio un teléfono que ingresó apagado, conservando el mismo expediente. */
export const RegistrarImeiDialog = ({
  warranty, trigger,
}: {
  warranty: Warranty;
  trigger: React.ReactNode;
}) => {
  const runAction = useRunAction();
  const [open, setOpen] = useState(false);
  const [imei, setImei] = useState("");
  const validacion = imei.trim() ? (esCodigoInterno(imei) ? "interno" : errorDeImei(imei)) : null;
  const save = async () => {
    const result = await runAction(
      (db, actor) => registrarImeiRealGarantia(db, actor, { warrantyId: warranty.id, imei }),
      { success: "IMEI real registrado correctamente", key: "garantia-registrar-imei:" + warranty.id },
    );
    if (result) {
      setOpen(false);
      setImei("");
    }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="nx-warranty-dialog--centered sm:max-w-md nx-warranty-dialog--premium">
        <DialogHeader>
          <DialogTitle>Registrar IMEI real</DialogTitle>
          <DialogDescription>
            Garantía {warranty.code}. El código de custodia temporal se reemplazará por el IMEI real,
            sin perder el cliente, las observaciones, los documentos ni el historial.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label htmlFor={"warranty-imei-" + warranty.id}>IMEI real del celular (15 dígitos)</Label>
          <Input
            id={"warranty-imei-" + warranty.id}
            value={imei}
            onChange={(event) => setImei(event.target.value)}
            placeholder="Escanea o escribe el IMEI real"
            inputMode="numeric"
            autoComplete="off"
            className="font-mono"
          />
          {validacion ? (
            <p role="alert" className="text-xs text-destructive">{validacion === "interno" ? "Introduce el IMEI real, no otro código provisional." : "El IMEI debe tener 15 dígitos y un dígito de control válido."}</p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Si el IMEI pertenece a una unidad vendida registrada, NEXORA recuperará su pedido original.
            Si es una venta anterior al sistema, conservará el serial como dato manual.
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
          <Button type="button" loading={runAction.pending} disabled={!imei.trim() || Boolean(validacion)}
            onClick={() => void save()}>Guardar IMEI real</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Registra el diagnóstico del taller y su resolución operativa. */
export const DiagnosticoDialog = ({
  warranty,
  trigger,
}: {
  warranty: Warranty;
  trigger: React.ReactNode;
}) => {
  const { t } = useTranslation();
  const runAction = useRunAction();
  const [open, setOpen] = useState(false);
  const [diagnostico, setDiagnostico] = useState("");
  const [resolucion, setResolucion] = useState<WarrantyResolution | "">("");
  const [replacementUnitId, setReplacementUnitId] = useState("");

  const esCambio = resolucion === "cambio";
  // La resolución es la misma para garantías de cliente y fallas de inventario.
  // "Defectuoso" queda reservado a registros antiguos, no se ofrece en diagnósticos nuevos.
  const opcionesResolucion: WarrantyResolution[] = ["reparado", "cambio", "sin_falla"];

  const save = async () => {
    if (!resolucion) return;
    const result = await runAction(
      (db, actor) =>
        registrarDiagnostico(db, actor, {
          warrantyId: warranty.id,
          diagnostico,
          resolucion,
          replacementUnitId: esCambio ? replacementUnitId : undefined,
        }),
      { success: "warranty.diagnosed", key: `garantia-diagnostico:${warranty.id}` },
    );
    if (result) {
      setOpen(false);
      setDiagnostico("");
      setResolucion("");
      setReplacementUnitId("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="nx-warranty-dialog--centered sm:max-w-md nx-warranty-dialog--premium">
        <DialogHeader>
          <DialogTitle>{t("warranty.diagnoseTitle")}</DialogTitle>
          <DialogDescription>{warranty.code}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="diagText">{t("warranty.diagnosis")}</Label>
            <Textarea
              id="diagText"
              rows={2}
              value={diagnostico}
              placeholder={t("warranty.diagnosisPlaceholder")}
              onChange={(event) => setDiagnostico(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>{t("warranty.resolution")}</Label>
            <OptionSelect
              value={resolucion || undefined}
              onChange={(value) => setResolucion(value as WarrantyResolution)}
              options={opcionesResolucion.map((value) => ({
                value,
                label: t(`warrantyResolution.${value}`),
              }))}
              placeholder={t("warranty.selectResolution")}
            />
          </div>
          {esCambio ? (
            <div className="space-y-2">
              <Label>{t("warranty.replacementUnit")}</Label>
              <p className="text-xs text-muted-foreground">El serial debe pertenecer a una unidad disponible de la misma referencia.</p>
              <ReplacementSerialField
                warranty={warranty}
                value={replacementUnitId}
                onChange={setReplacementUnitId}
              />
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            loading={runAction.pending}
            disabled={!diagnostico.trim() || !resolucion || (esCambio && !replacementUnitId)}
            onClick={() => void save()}
          >
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Entrega la garantía al cliente; con "cambio" exige elegir el reemplazo. */
export const EntregarDialog = ({
  warranty,
  trigger,
}: {
  warranty: Warranty;
  trigger: React.ReactNode;
}) => {
  const { t } = useTranslation();
  const { db } = useStore();
  const runAction = useRunAction();
  const [open, setOpen] = useState(false);
  // Si el diagnóstico ya guardó el serial del reemplazo, se usa ese; solo se elige aquí en
  // casos anteriores a ese cambio.
  const [replacementUnitId, setReplacementUnitId] = useState(warranty.replacementUnitId ?? "");
  const [devolverABodega, setDevolverABodega] = useState(false);
  const [reembolso, setReembolso] = useState(false);
  const [originalAptoReventa, setOriginalAptoReventa] = useState(false);
  const [observacionInspeccion, setObservacionInspeccion] = useState("");
  const [destinoDefectuoso, setDestinoDefectuoso] = useState<"cambio" | "reembolso" | "bodega">("cambio");

  const defectuoso = warranty.resolucion === "defectuoso";
  const conCliente = garantiaTieneCliente(warranty);
  const cambioInventario = warranty.resolucion === "cambio" && !conCliente;
  const esCambioDeClienteNoDefectuoso = warranty.resolucion === "cambio" && conCliente && !defectuoso;
  const needsReplacement = warranty.resolucion === "cambio" || (defectuoso && conCliente && destinoDefectuoso === "cambio");
  // Al reparar o no encontrar falla, el equipo puede volver al cliente o quedar disponible en
  // bodega. También se permite hacerlo con una garantía previa, registrando el serial manual.
  const puedeElegirBodega =
    (warranty.resolucion === "reparado" || warranty.resolucion === "sin_falla") &&
    garantiaTieneCliente(warranty);
  const serialOriginal = warranty.unitId
    ? db.units.find((item) => item.id === warranty.unitId)?.serial
    : warranty.imeiManual;
  const serialReemplazo = replacementUnitId
    ? db.units.find((item) => item.id === replacementUnitId)?.serial
    : undefined;
  // Las fallas de inventario no tienen cliente: al terminar el servicio regresan a bodega.
  const sinClienteReparado =
    (warranty.resolucion === "reparado" || warranty.resolucion === "sin_falla") &&
    !garantiaTieneCliente(warranty);
  const reembolsoElegido = conCliente && (defectuoso ? destinoDefectuoso === "reembolso" : reembolso);
  const aBodega = cambioInventario || reembolsoElegido || devolverABodega || sinClienteReparado || (defectuoso && (!conCliente || destinoDefectuoso !== "cambio"));

  const save = async () => {
    const result = await runAction(
      (db2, actor) =>
        entregarGarantia(db2, actor, {
          warrantyId: warranty.id,
          replacementUnitId: needsReplacement ? replacementUnitId : undefined,
          devolverABodega: puedeElegirBodega ? devolverABodega : undefined,
          reembolso: reembolsoElegido,
          originalAptoReventa,
          observacionInspeccion,
          destinoDefectuoso: defectuoso ? (conCliente ? destinoDefectuoso : "bodega") : undefined,
        }),
      { success: aBodega ? "warranty.returnedToStock" : "warranty.delivered", key: `garantia-entrega:${warranty.id}` },
    );
    if (result) {
      setOpen(false);
      setReplacementUnitId(warranty.replacementUnitId ?? "");
      setDevolverABodega(false);
      setReembolso(false);
      setOriginalAptoReventa(false);
      setObservacionInspeccion("");
      setDestinoDefectuoso("cambio");
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md nx-warranty-dialog--centered nx-warranty-dialog--premium">
        <DialogHeader>
          <DialogTitle>
            {cambioInventario
              ? t("warranty.inventoryChangeTitle")
              : sinClienteReparado
                ? t("warranty.resolveTitle")
                : t("warranty.deliverTitle")}
          </DialogTitle>
          <DialogDescription>
            {cambioInventario
              ? t("warranty.inventoryChangeHint")
              : defectuoso
                ? "Este caso proviene de un registro histórico: revisa el destino antes de cerrarlo."
                : needsReplacement
                  ? t("warranty.deliverReplacementHint")
                  : sinClienteReparado
                    ? t("warranty.resolveHint")
                    : t("warranty.deliverHint")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {defectuoso ? (
            <div className="space-y-2">
              <Label>Destino del equipo defectuoso</Label>
              {conCliente ? (
                <div className="grid gap-2">
                  <button type="button" className={cn("rounded-md border px-3 py-2 text-left text-sm", destinoDefectuoso === "cambio" && "border-primary bg-primary/10")} onClick={() => setDestinoDefectuoso("cambio")}>
                    <strong>Entregar reemplazo al cliente</strong><span className="block text-muted-foreground">Solicitar serial nuevo; el anterior queda defectuoso en bodega.</span>
                  </button>
                  <button type="button" className={cn("rounded-md border px-3 py-2 text-left text-sm", destinoDefectuoso === "reembolso" && "border-primary bg-primary/10")} onClick={() => setDestinoDefectuoso("reembolso")}>
                    <strong>Reembolso al cliente</strong><span className="block text-muted-foreground">Equipo defectuoso queda en bodega. El dinero se registra por separado.</span>
                  </button>
                </div>
              ) : <p className="rounded-md bg-muted/50 p-3 text-sm">Falla de inventario: queda defectuoso en bodega; no se entrega a un cliente.</p>}
            </div>
          ) : null}
          {conCliente && !defectuoso && warranty.resolucion !== "cambio" ? (
            <div className="space-y-2 rounded-md border p-3">
              <Label>Decisión comercial</Label>
              <div className="grid gap-2">
                <button type="button" className={cn("rounded-md border px-3 py-2 text-left text-sm", !reembolso && "border-primary bg-primary/10")} onClick={() => setReembolso(false)}>
                  <strong>Continuar sin reembolso</strong>
                  <span className="block text-muted-foreground">Resolver según el diagnóstico registrado.</span>
                </button>
                <button type="button" className={cn("rounded-md border px-3 py-2 text-left text-sm", reembolso && "border-primary bg-primary/10")} onClick={() => { setReembolso(true); setDevolverABodega(false); }}>
                  <strong>Acordar reembolso al cliente</strong>
                  <span className="block text-muted-foreground">No clasifica el celular como defectuoso. El dinero se registra por separado.</span>
                </button>
              </div>
            </div>
          ) : null}
          {needsReplacement ? (
            <div className="space-y-2">
              <Label>{t("warranty.replacementUnit")}</Label>
              <p className="text-xs text-muted-foreground">El serial se seleccionó en Servicio. Si ya no está disponible, puedes cambiarlo por otro de la misma referencia.</p>
              <ReplacementSerialField
                warranty={warranty}
                value={replacementUnitId}
                onChange={setReplacementUnitId}
              />
            </div>
          ) : null}
          {puedeElegirBodega && !reembolso ? (
            <div className="flex gap-1 rounded-md border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setDevolverABodega(false)}
                className={cn(
                  "flex-1 rounded px-3 py-1.5 text-sm font-medium transition-colors",
                  !devolverABodega ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                )}
              >
                {t("warranty.deliverToCustomer")}
              </button>
              <button
                type="button"
                onClick={() => setDevolverABodega(true)}
                className={cn(
                  "flex-1 rounded px-3 py-1.5 text-sm font-medium transition-colors",
                  devolverABodega ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                )}
              >
                {t("warranty.returnToStock")}
              </button>
            </div>
          ) : null}
          {esCambioDeClienteNoDefectuoso ? (
            <div className="space-y-3 rounded-md border p-3">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <Checkbox checked={originalAptoReventa} onCheckedChange={(value) => setOriginalAptoReventa(value === true)} />
                Equipo original inspeccionado y apto para vender
              </label>
              <p className="text-xs text-muted-foreground">Sin inspección, el original queda en revisión, NO disponible para venta.</p>
              {originalAptoReventa ? (
                <Textarea rows={2} value={observacionInspeccion} onChange={(event) => setObservacionInspeccion(event.target.value)} placeholder="Describe el estado físico y las pruebas realizadas" />
              ) : null}
            </div>
          ) : null}
          <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
            {cambioInventario
              ? t("warranty.inventoryChangeEffect", { original: serialOriginal ?? "—", replacement: serialReemplazo ?? "—" })
              : warranty.resolucion === "cambio" && !defectuoso
                ? `Serial original ${serialOriginal ?? "—"}: ${originalAptoReventa ? "apto y disponible en bodega" : "en revisión, NO vendible"}. Serial de reemplazo ${serialReemplazo ?? "—"}: entregado al cliente.`
                : reembolsoElegido && !defectuoso
                  ? `Reembolso acordado. Serial original ${serialOriginal ?? "—"}: disponible en bodega. El movimiento de dinero se registra por separado.`
                  : defectuoso
                    ? (destinoDefectuoso === "cambio" && conCliente ? "Registro histórico: el reemplazo sale del inventario y el original queda marcado como defectuoso." : "Registro histórico: el equipo requiere revisar el destino guardado antes de cerrar.")
                    : aBodega
                      ? t("warranty.deliverEffect.bodega")
                      : t(`warranty.deliverEffect.${warranty.resolucion ?? "reparado"}`)}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            loading={runAction.pending}
            disabled={(needsReplacement && !replacementUnitId) || (originalAptoReventa && observacionInspeccion.trim().length < 12)}
            onClick={() => void save()}
          >
            {cambioInventario
              ? t("warranty.inventoryChangeConfirm")
              : reembolsoElegido && !defectuoso
                ? "Acordar reembolso y devolver a bodega"
                : defectuoso
                  ? (conCliente && destinoDefectuoso === "cambio" ? "Confirmar cambio" : conCliente ? "Acordar reembolso" : "Cerrar registro histórico")
                  : devolverABodega
                    ? t("warranty.returnToStock")
                    : sinClienteReparado
                      ? t("warranty.resolveToStock")
                      : t("warranty.deliver")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Devuelve el equipo, registra su inspección y define si vuelve vendible a bodega. */
export const DevolverDialog = ({
  warranty,
  trigger,
}: {
  warranty: Warranty;
  trigger: React.ReactNode;
}) => {
  const { t } = useTranslation();
  const runAction = useRunAction();
  const [open, setOpen] = useState(false);
  const [motivo, setMotivo] = useState("");

  const save = async () => {
    const result = await runAction(
      (db, actor) => devolverGarantia(db, actor, {
        warrantyId: warranty.id,
        motivo: motivo.trim(),
      }),
      {
        success: "warranty.returnedAvailable",
        key: `garantia-devolver:${warranty.id}`,
      },
    );
    if (result) {
      setOpen(false);
      setMotivo("");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) setMotivo("");
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md nx-warranty-dialog--centered nx-warranty-dialog--premium">
        <DialogHeader>
          <DialogTitle>{t("warranty.returnTitle")}</DialogTitle>
          <DialogDescription>{t("warranty.returnHint")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label htmlFor="garantia-devolver-observacion">Motivo de la devolución (opcional)</Label>
          <Textarea
            id="garantia-devolver-observacion"
            rows={3}
            value={motivo}
            placeholder={t("warranty.returnPlaceholder")}
            onChange={(event) => setMotivo(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Al confirmar, el serial sale de cualquier pedido y vuelve a bodega como seminuevo,
            disponible para una nueva venta.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={runAction.pending}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            loading={runAction.pending}
            onClick={() => void save()}
          >
            {t("warranty.returnConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/**
 * Técnicos externos. Con `onSelect` sirve para elegir a quién enviar los casos
 * (y se cierra al elegir); sin él es solo la administración de la lista. Alta,
 * activación y baja las exige la acción con permiso de administrador, así que
 * los controles solo se ofrecen a administradores.
 */
export const TecnicosDialog = ({
  trigger,
  onSelect,
}: {
  trigger: React.ReactNode;
  onSelect?: (tecnicoId: string) => void;
}) => {
  const { t } = useTranslation();
  const { db } = useStore();
  const runAction = useRunAction();
  const { isAdmin } = usePermissions();
  const [open, setOpen] = useState(false);
  const [nombre, setNombre] = useState("");
  const [seleccion, setSeleccion] = useState("");

  const save = async () => {
    const result = await runAction((db2, actor) => createTecnico(db2, actor, { nombre }), {
      key: "tecnico-crear",
    });
    if (result) setNombre("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="nx-warranty-dialog--centered sm:max-w-md nx-warranty-dialog--premium">
        <DialogHeader>
          <DialogTitle>{t("warranty.tecnicoManage")}</DialogTitle>
          <DialogDescription>{t("warranty.tecnicoManageHint")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <ul className="divide-y rounded-md border">
            {db.tecnicos.map((tecnico) => (
              <li key={tecnico.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Wrench className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="truncate text-sm">{tecnico.nombre}</span>
                  <ActiveBadge isActive={tecnico.activo} />
                </div>
                {isAdmin ? (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void runAction((db2, actor) =>
                          updateTecnico(db2, actor, { id: tecnico.id, activo: !tecnico.activo }),
                        )
                      }
                    >
                      {tecnico.activo ? t("common.deactivate") : t("common.activate")}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-destructive"
                      onClick={() => void runAction((db2, actor) => deleteTecnico(db2, actor, { id: tecnico.id }))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>

          {isAdmin ? (
            <div className="flex gap-2">
              <Input
                value={nombre}
                placeholder={t("warranty.tecnicoNew")}
                onChange={(event) => setNombre(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (!event.repeat) void save();
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                loading={runAction.pending}
                onClick={() => void save()}
              >
                <Plus />
              </Button>
            </div>
          ) : null}

          {onSelect && db.tecnicos.length > 0 ? (
            <div className="space-y-2">
              <Label>{t("warranty.tecnicoSelect")}</Label>
              <OptionSelect
                value={seleccion}
                onChange={(value) => {
                  if (!value) return;
                  onSelect(value);
                  setSeleccion("");
                  setOpen(false);
                }}
                options={db.tecnicos
                  .filter((tecnico) => tecnico.activo)
                  .map((tecnico) => ({ value: tecnico.id, label: tecnico.nombre }))}
                placeholder={t("warranty.tecnicoSelect")}
              />
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** Permite corregir el motivo de devolución desde el detalle, dejando rastro de auditoría. */
export const EditarMotivoGarantiaDialog = ({
  warranty,
  trigger,
}: {
  warranty: Warranty;
  trigger: React.ReactNode;
}) => {
  const { t } = useTranslation();
  const runAction = useRunAction();
  const [open, setOpen] = useState(false);
  const [motivo, setMotivo] = useState(warranty.reason);

  const motivoNormalizado = motivo.trim();
  const puedeGuardar = motivoNormalizado.length > 0 && motivoNormalizado !== warranty.reason.trim();

  const save = async () => {
    if (!puedeGuardar) return;
    const result = await runAction(
      (db, actor) => actualizarMotivoGarantia(db, actor, {
        warrantyId: warranty.id,
        reason: motivo,
      }),
      {
        success: "warranty.reasonUpdated",
        key: `warranty-reason:${warranty.id}`,
      },
    );
    if (result) setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (value) setMotivo(warranty.reason);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg nx-warranty-dialog--centered nx-warranty-dialog--premium">
        <DialogHeader>
          <DialogTitle>{t("warranty.editReasonTitle")}</DialogTitle>
          <DialogDescription>{t("warranty.editReasonHint")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="warranty-reason-edit">{t("warranty.reason")}</Label>
          <Textarea
            id="warranty-reason-edit"
            rows={4}
            value={motivo}
            onChange={(event) => setMotivo(event.target.value)}
            placeholder={t("warranty.reasonPlaceholder")}
            autoFocus
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            loading={runAction.pending}
            disabled={!puedeGuardar}
            onClick={() => void save()}
          >
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Corrige el cliente del caso: elige uno registrado o lo escribe manualmente. */
export const EditarClienteDialog = ({
  warranty,
  trigger,
}: {
  warranty: Warranty;
  trigger: React.ReactNode;
}) => {
  const { t } = useTranslation();
  const { db } = useStore();
  const runAction = useRunAction();
  const [open, setOpen] = useState(false);
  const [modo, setModo] = useState<"registrado" | "manual">(
    warranty.customerId ? "registrado" : "manual",
  );
  const [customerId, setCustomerId] = useState(warranty.customerId ?? "");
  const [clienteManual, setClienteManual] = useState(warranty.clienteManual ?? "");

  const opcionesClientes = useMemo(
    () =>
      [...db.customers]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((item) => ({ value: item.id, label: item.name })),
    [db.customers],
  );

  const reset = () => {
    setModo(warranty.customerId ? "registrado" : "manual");
    setCustomerId(warranty.customerId ?? "");
    setClienteManual(warranty.clienteManual ?? "");
  };

  const puedeGuardar =
    modo === "registrado" ? Boolean(customerId) : clienteManual.trim().length > 0;

  const save = async () => {
    if (!puedeGuardar) return;
    const result = await runAction(
      (db2, actor) =>
        actualizarClienteGarantia(db2, actor, {
          warrantyId: warranty.id,
          customerId: modo === "registrado" ? customerId : undefined,
          clienteManual: modo === "manual" ? clienteManual : undefined,
        }),
      { success: "warranty.clienteActualizado" },
    );
    if (result) setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (value) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="nx-warranty-dialog--centered nx-warranty-dialog--premium">
        <DialogHeader>
          <DialogTitle>{t("warranty.editarClienteTitle")}</DialogTitle>
          <DialogDescription>{t("warranty.editarClienteHint")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={modo === "registrado" ? "default" : "outline"}
              onClick={() => setModo("registrado")}
            >
              {t("warranty.clienteRegistrado")}
            </Button>
            <Button
              type="button"
              variant={modo === "manual" ? "default" : "outline"}
              onClick={() => setModo("manual")}
            >
              {t("warranty.clienteManualOpcion")}
            </Button>
          </div>

          {modo === "registrado" ? (
            <div className="space-y-2">
              <Label>{t("customer.title")}</Label>
              <OptionSelect
                value={customerId}
                onChange={setCustomerId}
                options={opcionesClientes}
                placeholder={t("common.select")}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <Label>{t("warranty.clienteManualLabel")}</Label>
              <Input
                value={clienteManual}
                onChange={(event) => setClienteManual(event.target.value)}
                placeholder={t("warranty.clienteManualPlaceholder")}
                autoFocus
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (!event.repeat) void save();
                  }
                }}
              />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            {t("common.cancel")}
          </Button>
          <Button loading={runAction.pending} disabled={!puedeGuardar} onClick={() => void save()}>
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};


/** Devolución directa solo cuando la inspección física confirma aptitud de TODOS los equipos. */
export const DevolucionDirectaDialog = ({
  count, trigger, onConfirm,
}: {
  count: number;
  trigger: React.ReactNode;
  onConfirm: (nota: string) => Promise<boolean>;
}) => {
  const [open, setOpen] = useState(false);
  const [apto, setApto] = useState(false);
  const [nota, setNota] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!apto || nota.trim().length < 12 || saving) return;
    setSaving(true);
    try {
      if (await onConfirm(nota.trim())) {
        setOpen(false);
        setApto(false);
        setNota("");
      }
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md nx-warranty-dialog--centered nx-warranty-dialog--premium">
        <DialogHeader>
          <DialogTitle>Devolver {count} equipo(s) a stock disponible</DialogTitle>
          <DialogDescription>
            El cierre directo no registra un diagnóstico ni un pago de dinero.
            Solo úsalo después de comprobar físicamente que los equipos están aptos para reventa.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
            <Checkbox checked={apto} onCheckedChange={(value) => setApto(value === true)} />
            <span>Inspeccioné físicamente TODOS los equipos seleccionados y confirmo que pueden venderse.</span>
          </label>
          <div className="space-y-2">
            <Label htmlFor="inspeccion-directa-nota">Evidencia de la inspección</Label>
            <Textarea id="inspeccion-directa-nota" value={nota} rows={3}
              onChange={(event) => setNota(event.target.value)}
              placeholder="Pantalla, batería, funciones y condición física comprobadas" />
          </div>
          <p className="text-xs text-muted-foreground">
            Si un equipo requiere reparación, no lo marques apto ni uses esta acción.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>Cancelar</Button>
          <Button loading={saving} disabled={!apto || nota.trim().length < 12 || saving} onClick={() => void save()}>
            Confirmar inspección y entrada
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Registro del pago EFECTUADO, independiente del acuerdo de reembolso. */
export const PagoReembolsoDialog = ({ warranty, trigger }: { warranty: Warranty; trigger: React.ReactNode }) => {
  const runAction = useRunAction();
  const [open, setOpen] = useState(false);
  const [monto, setMonto] = useState("");
  const [metodo, setMetodo] = useState("");
  const [referencia, setReferencia] = useState("");
  const save = async () => {
    const result = await runAction(
      (db, actor) => registrarPagoReembolso(db, actor, {
        warrantyId: warranty.id, monto: Number(monto), metodo: metodo.trim(), referencia: referencia.trim(),
      }),
      { success: "Reembolso registrado como pagado", key: `reembolso-pago:${warranty.id}` },
    );
    if (result) { setOpen(false); setMonto(""); setMetodo(""); setReferencia(""); }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md nx-warranty-dialog--centered nx-warranty-dialog--premium">
        <DialogHeader>
          <DialogTitle>Registrar reembolso pagado</DialogTitle>
          <DialogDescription>
            Confirma únicamente si el dinero YA fue entregado. Esta acción no ejecuta transferencias bancarias ni modifica inventario.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="space-y-2">
            <Label htmlFor="reembolso-monto">Monto pagado (COP)</Label>
            <Input id="reembolso-monto" type="number" min="0.01" step="0.01" inputMode="decimal"
              value={monto} onChange={(event) => setMonto(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="reembolso-metodo">Medio de pago</Label>
            <Input id="reembolso-metodo" value={metodo} placeholder="Transferencia / efectivo / otro"
              onChange={(event) => setMetodo(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="reembolso-referencia">Referencia o comprobante</Label>
            <Input id="reembolso-referencia" value={referencia} onChange={(event) => setReferencia(event.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
          <Button loading={runAction.pending}
            disabled={!monto || Number(monto) <= 0 || !metodo.trim() || !referencia.trim()}
            onClick={() => void save()}>Confirmar pago efectuado</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Clasifica el IMEI devuelto en revisión luego del cierre de la garantía. */
export const ClasificarDevueltoDialog = ({ warranty, trigger }: { warranty: Warranty; trigger: React.ReactNode }) => {
  const runAction = useRunAction();
  const [open, setOpen] = useState(false);
  const [apto, setApto] = useState(false);
  const [observacion, setObservacion] = useState("");
  const save = async () => {
    const result = await runAction(
      (db, actor) => clasificarUnidadDevuelta(db, actor, {
        warrantyId: warranty.id, aptoParaVenta: apto, observacion: observacion.trim(),
      }),
      { success: apto ? "Equipo inspeccionado e ingresado a bodega" : "Equipo clasificado como defectuoso" },
    );
    if (result) { setOpen(false); setApto(false); setObservacion(""); }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md nx-warranty-dialog--centered nx-warranty-dialog--premium">
        <DialogHeader>
          <DialogTitle>Clasificar equipo devuelto</DialogTitle>
          <DialogDescription>
            El equipo solo volverá a estar vendible cuando confirmes que está apto tras la inspección física.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <Label>Resultado de inspección</Label>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant={apto ? "default" : "outline"} onClick={() => setApto(true)}>Apto para vender</Button>
            <Button variant={!apto ? "default" : "outline"} onClick={() => setApto(false)}>Defectuoso</Button>
          </div>
          <Label htmlFor="clasificacion-observacion">Informe de inspección</Label>
          <Textarea id="clasificacion-observacion" rows={3} value={observacion}
            onChange={(event) => setObservacion(event.target.value)}
            placeholder="Estado físico, pruebas, defectos o reparaciones verificadas" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
          <Button loading={runAction.pending} disabled={observacion.trim().length < 12} onClick={() => void save()}>
            Confirmar clasificación
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
