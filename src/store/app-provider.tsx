/**
 * Proveedor único de la aplicación.
 *
 * La sesión la administra el servicio de autenticación del backend (Supabase Auth)
 * y el inventario se carga desde la base de datos al iniciar sesión. Cada acción
 * de dominio se ejecuta sobre una copia y, si termina sin errores, se sube al
 * servidor solo lo que cambió. Los cambios que hacen otros dispositivos llegan
 * en vivo por tiempo real y se aplican sin volver a subirse.
 *
 * Escaneo rápido: varias acciones pueden estar guardándose a la vez. Para que la
 * pantalla no "parpadee" (un serial que se agrega, se quita y vuelve a aparecer):
 *  - las acciones toman turno para leer/aplicar sobre el inventario más reciente;
 *  - los guardados viajan en cola, de uno en uno y en orden;
 *  - mientras haya guardados o una descarga en curso, el tiempo real se acumula y se
 *    aplica al final (no pisa lo que aún se está guardando);
 *  - una resincronización completa nunca reemplaza la pantalla con una foto vieja
 *    del servidor: si durante la descarga hubo actividad local, se descarta y se repite.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { BusyIndicator } from "@/components/shared/busy-indicator";
import { LoadingScreen, type LoadingPhase } from "@/components/shared/loading-screen";
import { supabase } from "@/integrations/supabase/client";
import {
  detalleTecnico,
  consultarPerfilSesion,
  pullDb,
  pullSerialSnapshots,
  SERIAL_SNAPSHOT_BATCH_LIMIT,
  pushDb,
  recuperarOperacionPendiente,
  suscribirCambios,
  type CambioRemoto,
  type InventoryLoadProgress,
} from "@/lib/backend";
import { cloneDb, DomainError, emptyDb } from "@/lib/db";
import { acknowledgeOperationReceipt, currentOperationJournal, readOperationReceipt, type OperationReceipt, type ReceiptStorage } from "@/lib/operation-receipts";
import { shouldAutoRefresh, type AutomaticRefreshReason } from "@/lib/automatic-refresh";
import type { Actor, Db } from "@/lib/types";
import { AppContext, ModuleDataContext, type AppValue } from "./contexts";
import { collectionLoaded, initialDownloadScope, mergeDeferredCollections, type DataCoverage, type DownloadScope } from "@/lib/module-data";
import { StartupContext } from "./startup-context";
import { measureStartupStep } from "@/lib/startup-diagnostics";
import { beginMonitoringSession, endMonitoringSession, clearOfficialUsageReading, startMeasurement, startIncident, startSyncMeasurement, startupStageRecorder, observeConnection, observeRealtime, observeSyncPending, observeReceiptPending } from "@/lib/monitor-session";

/** Inventario vacío mientras no hay sesión: las rutas privadas no se muestran. */
const DB_VACIA = emptyDb();

// Solo se inspecciona el comprobante local del espacio actual; no consulta el servidor.
const observeLocalReceipt = (actorId: string) => {
  try {
    const journal = currentOperationJournal(actorId);
    observeReceiptPending(Boolean(readOperationReceipt(journal.storage, journal.key)));
  } catch { observeReceiptPending(null); }
};

/** Las bitácoras se muestran con lo más reciente primero. */
const AL_INICIO = new Set(["auditLogs", "movements"]);

const esperarPerfil = (signal: AbortSignal) => new Promise<void>(resolve => {
  if (signal.aborted) { resolve(); return; }
  const finish = () => {
    clearTimeout(timer);
    signal.removeEventListener("abort", finish);
    resolve();
  };
  const timer = setTimeout(finish, 400);
  signal.addEventListener("abort", finish, { once: true });
});
type LoginResult = Awaited<ReturnType<AppValue["login"]>>;
type OpeningSession = { user: { id: string; email?: string | null } } | null;
const failedOpening = (): LoginResult => ({ ok: false, error: "errors.loadFailed" });

const traducirErrorAuth = (mensaje: string) => {
  const m = mensaje.toLowerCase();
  if (m.includes("invalid login") || m.includes("invalid credentials")) {
    return "errors.invalidCredentials";
  }
  if (m.includes("already registered") || m.includes("already been registered")) {
    return "errors.emailDuplicated";
  }
  if (m.includes("password")) return "errors.passwordTooShort";
  if (m.includes("email")) return "errors.emailInvalid";
  return "errors.unexpected";
};

/**
 * El perfil lo crea un disparador del backend al registrarse; puede tardar unos
 * milisegundos en estar visible, así que se reintenta la lectura.
 */
const buscarPerfil = async (userId: string, signal: AbortSignal) => {
  let errorFinal: unknown;
  for (let intento = 0; intento < 4; intento += 1) {
    if (signal.aborted) throw new Error("Verificación de sesión cancelada");
    try {
      // No usar leerPerfil aquí: esa función convierte los errores de red en null,
      // indistinguible de un perfil inexistente. Un fallo temporal no debe cerrar sesión.
      const perfil = await consultarPerfilSesion(userId, signal);
      if (signal.aborted) throw new Error("Verificación de sesión cancelada");
      errorFinal = undefined;
      if (perfil) return perfil;
    } catch (error) {
      errorFinal = error;
    }
    if (signal.aborted) throw new Error("Verificación de sesión cancelada");
    if (intento < 3) await esperarPerfil(signal);
  }
  if (errorFinal) throw errorFinal;
  return null;
};

/**
 * ¿Este cambio modificaría algo de verdad? Los ecos de lo que acabamos de
 * guardar no, y así se evita clonar todo el inventario sin motivo.
 */
const cambioEsNuevo = (db: Db, cambio: CambioRemoto): boolean => {
  if (cambio.coleccion === "settings") {
    const ajustes = cambio.item as Db["settings"] | undefined;
    return Boolean(ajustes) && JSON.stringify(db.settings) !== JSON.stringify(ajustes);
  }

  const filas =
    (db as unknown as Record<string, { id: string }[]>)[cambio.coleccion] ?? [];

  if (cambio.tipo === "borrar") return filas.some((fila) => fila.id === cambio.id);

  const item = cambio.item as { id: string } | undefined;
  if (!item) return false;
  const actual = filas.find((fila) => fila.id === item.id);
  return !actual || JSON.stringify(actual) !== JSON.stringify(item);
};

/**
 * Aplica un cambio llegado del servidor sobre el inventario en memoria.
 * Devuelve true solo si algo cambió de verdad (los ecos de lo propio se ignoran).
 */
const aplicarCambioRemoto = (db: Db, cambio: CambioRemoto): boolean => {
  const destino = db as unknown as Record<string, unknown>;

  if (cambio.coleccion === "settings") {
    const ajustes = cambio.item as Db["settings"] | undefined;
    if (!ajustes) return false;
    if (JSON.stringify(db.settings) === JSON.stringify(ajustes)) return false;
    db.settings = ajustes;
    return true;
  }

  const filas = (destino[cambio.coleccion] as { id: string }[] | undefined) ?? [];

  if (cambio.tipo === "borrar") {
    const restantes = filas.filter((fila) => fila.id !== cambio.id);
    if (restantes.length === filas.length) return false;
    destino[cambio.coleccion] = restantes;
    return true;
  }

  const item = cambio.item as { id: string } | undefined;
  if (!item) return false;

  const indice = filas.findIndex((fila) => fila.id === item.id);
  if (indice < 0) {
    const siguientes = AL_INICIO.has(cambio.coleccion) ? [item, ...filas] : [...filas, item];
    destino[cambio.coleccion] =
      cambio.coleccion === "auditLogs" && siguientes.length > 500
        ? siguientes.slice(0, 500)
        : siguientes;
    return true;
  }

  if (JSON.stringify(filas[indice]) === JSON.stringify(item)) return false;
  filas[indice] = item;
  return true;
};

/** Solo avisa de cambios confirmados que afectan la disponibilidad. No transmite
 * fichas completas ni cambia inventario desde otra pestaña. */
const serialesModificados = (antes: Db, despues: Db): string[] => {
  const anteriores = new Map(antes.units.map(u => [u.id, u]));
  const actuales = new Map(despues.units.map(u => [u.id, u]));
  const seriales = new Set<string>();
  const marcar = (id: string) => {
    const old = anteriores.get(id), next = actuales.get(id);
    if (old) seriales.add(old.serial);
    if (next) seriales.add(next.serial);
  };
  for (const u of despues.units) {
    const previo = anteriores.get(u.id);
    if (!previo || previo.serial !== u.serial || previo.status !== u.status ||
      previo.productId !== u.productId || previo.condition !== u.condition || previo.color !== u.color) marcar(u.id);
  }
  for (const u of antes.units) if (!actuales.has(u.id)) marcar(u.id);
  const linksAntes = new Map(antes.orderItemUnits.map(a => [a.id, a]));
  const linksAhora = new Map(despues.orderItemUnits.map(a => [a.id, a]));
  for (const a of despues.orderItemUnits) {
    const previa = linksAntes.get(a.id);
    if (!previa || previa.unitId !== a.unitId || previa.orderItemId !== a.orderItemId) {
      marcar(a.unitId); if (previa) marcar(previa.unitId);
    }
  }
  for (const a of antes.orderItemUnits) if (!linksAhora.has(a.id)) marcar(a.unitId);
  const estados = new Map(antes.orders.map(o => [o.id, o.status]));
  const cambiados = new Set(despues.orders.filter(o => estados.get(o.id) !== o.status).map(o => o.id));
  const vigentes = new Set(despues.orders.map(o => o.id));
  for (const o of antes.orders) if (!vigentes.has(o.id)) cambiados.add(o.id);
  if (cambiados.size) {
    for (const fuente of [antes, despues]) {
      const lineas = new Set(fuente.orderItems.filter(i => cambiados.has(i.orderId)).map(i => i.id));
      for (const a of fuente.orderItemUnits) if (lineas.has(a.orderItemId)) marcar(a.unitId);
    }
  }
  return [...seriales];
};

export const AppProvider = ({ children, trackWorkspace = false, progressiveLoading = false }: { children: React.ReactNode; trackWorkspace?: boolean; progressiveLoading?: boolean }) => {
  const [db, setDb] = useState<Db | null>(null);
  const [coverage, setCoverage] = useState<DataCoverage>("none");
  const coverageRef = useRef<DataCoverage>("none");
  const [user, setUser] = useState<Actor | null>(null);
  const [ready, setReady] = useState(false);
  const { t } = useTranslation();
  // Sesión abriéndose: mientras se verifica el perfil y se descarga el inventario.
  const [abriendo, setAbriendo] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState<LoadingPhase>("connection");
  const [inventoryProgress, setInventoryProgress] = useState<InventoryLoadProgress>();
  const [startupPending, setStartupPending] = useState(false);
  const startupAttemptRef = useRef<number | null>(null);
  const startupMeasurementRef = useRef<ReturnType<typeof startMeasurement> | null>(null);
  // Guardados en curso en el servidor (para el aviso global "Guardando…").
  const [guardando, setGuardando] = useState(0);
  const [sincronizando, setSincronizando] = useState(false);
  const [sincronizacionPendiente, setSincronizacionPendiente] = useState(false);
  const dbRef = useRef<Db | null>(null);
  const userRef = useRef<Actor | null>(null);
  const sesionRef = useRef<string | null | undefined>(undefined);
  const aperturaRef = useRef<{ id: string | null; task: Promise<LoginResult> } | null>(null);
  const loginRef = useRef<{ credentialsPending: boolean } | null>(null);
  const cierreRemotoRef = useRef<Promise<void> | null>(null);
  // Changes only on explicit login/logout, invalidating queued auth callbacks and old getSession reads.
  const authIntentRef = useRef(0);
  // Un cierre explícito no puede revertirse por una lectura de sesión atrasada.
  const cierreLocalRef = useRef(false);
  // Invalida cargas de sesión que terminen después de cerrar sesión o cambiar de usuario.
  const intentoSesionRef = useRef(0);
  const descargaSesionRef = useRef<AbortController | null>(null);
  const comprobandoPerfilRef = useRef(false);
  const pendientesRef = useRef<CambioRemoto[]>([]);
  const temporizadorRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Guardados en curso (desde que la acción se aplica en pantalla hasta que el servidor responde).
  const guardadosRef = useRef(0);
  // Guardados + descargas en curso: mientras sea > 0, el tiempo real solo se acumula.
  const bloqueosRef = useRef(0);
  // Cambia con cada acción local y cada guardado terminado: detecta fotos viejas del servidor.
  const versionRef = useRef(0);
  const refrescandoRef = useRef(false);
  const refreshFlightRef = useRef<{ session: number; task: Promise<void> } | null>(null);
  const operationalFlightRef = useRef<{ session: number; task: Promise<boolean> } | null>(null);
  const panelRealtimeConfirmedRef = useRef(false);
  const realtimeEpochRef = useRef(0);
  const ultimoIntentoCompletoRef = useRef<number | null>(null);
  const fallosDescargaRef = useRef(0);
  const refrescoPendienteRef = useRef(false);
  // No permitir nuevas escrituras sobre una copia cuyo guardado no fue confirmado.
  const guardadoSinConciliarRef = useRef(false);
  const comprobanteRevisadoRef = useRef<{ session: number; key: string; id: string } | null>(null);
  const realtimeConectadoRef = useRef(false);
  // Turno para "leer inventario → ejecutar acción → aplicar en pantalla" y cola de guardados.
  const turnoAccionRef = useRef<Promise<void>>(Promise.resolve());
  const colaGuardadoRef = useRef<Promise<void>>(Promise.resolve());
  const canalLocalRef = useRef<BroadcastChannel | null>(null);

  const aplicarCobertura = useCallback((next: DataCoverage) => { coverageRef.current = next; setCoverage(next); }, []);
  const aplicarDb = useCallback((next: Db | null) => {
    dbRef.current = next;
    setDb(next);
  }, []);

  const aplicarUsuario = useCallback((next: Actor | null) => {
    // A revoked admin role must not leave a manually recorded organization reading behind.
    if (next?.role !== "admin" && userRef.current?.role === "admin") clearOfficialUsageReading();
    userRef.current = next;
    setUser(next);
  }, []);

  /** Vuelca en bloque los cambios en vivo acumulados (una sola copia del inventario). */
  const volcarCambios = useCallback(() => {
    temporizadorRef.current = null;
    // Con un guardado o una descarga en curso los cambios se quedan acumulados:
    // se aplican al soltar el último bloqueo (ver liberarBloqueo).
    if (bloqueosRef.current > 0) return;
    const cambios = pendientesRef.current.splice(0).filter(change => collectionLoaded(coverageRef.current, change.coleccion));
    const actual = dbRef.current;
    if (cambios.length === 0 || !actual) return;

    // Si nada aporta (por ejemplo el eco de lo que ya guardamos), no se clona nada.
    if (!cambios.some((cambio) => cambioEsNuevo(actual, cambio))) return;

    const siguiente = cloneDb(actual);
    let huboCambios = false;
    for (const cambio of cambios) {
      if (aplicarCambioRemoto(siguiente, cambio)) huboCambios = true;
    }
    if (huboCambios) aplicarDb(siguiente);
  }, [aplicarDb]);

  /** Suelta un bloqueo; al llegar a cero se aplican los cambios en vivo acumulados. */
  const liberarBloqueo = useCallback(() => {
    bloqueosRef.current = Math.max(0, bloqueosRef.current - 1);
    if (bloqueosRef.current > 0) return;
    if (temporizadorRef.current) {
      clearTimeout(temporizadorRef.current);
      temporizadorRef.current = null;
    }
    volcarCambios();
  }, [volcarCambios]);

  const recibirCambio = useCallback(
    (cambio: CambioRemoto) => {
      pendientesRef.current.push(cambio);
      if (bloqueosRef.current > 0 || temporizadorRef.current) return;
      temporizadorRef.current = setTimeout(volcarCambios, 80);
    },
    [volcarCambios],
  );

  const aplicarCambios = useCallback(
    (cambios: CambioRemoto[]) => {
      cambios.forEach(recibirCambio);
    },
    [recibirCambio],
  );

  const abrirSesion = useCallback(
    (sesion: OpeningSession): Promise<LoginResult> => {
      const id = sesion?.user?.id ?? null;
      if (id && cierreLocalRef.current) return Promise.resolve(failedOpening());
      if (sesionRef.current === id) {
        const opening = aperturaRef.current;
        if (opening?.id === id) return opening.task;
        return Promise.resolve(id && userRef.current?.id === id && dbRef.current ? { ok: true } : failedOpening());
      }
      const cargar = async (): Promise<LoginResult> => {
        startupMeasurementRef.current?.("cancelled");
        startupMeasurementRef.current = null;
        if (id) {
          beginMonitoringSession();
          if (typeof navigator !== "undefined") observeConnection(navigator.onLine);
          observeSyncPending(false);
        } else endMonitoringSession();
        sesionRef.current = id;
        const intento = ++intentoSesionRef.current;
        // Never show or reuse another account’s private state during a new opening.
        pendientesRef.current = [];
        comprobanteRevisadoRef.current = null;
        aplicarCobertura("none");
        refreshFlightRef.current = null;
        operationalFlightRef.current = null;
        refrescandoRef.current = false;
        panelRealtimeConfirmedRef.current = false;
        refrescoPendienteRef.current = false;
        setSincronizando(false);
        if (userRef.current && userRef.current.id !== id) {
          aplicarUsuario(null);
          aplicarDb(null);
        }
        descargaSesionRef.current?.abort();
        const controller = new AbortController();
        descargaSesionRef.current = controller;
        ultimoIntentoCompletoRef.current = null;
        fallosDescargaRef.current = 0;
        realtimeConectadoRef.current = false;
        setSincronizacionPendiente(false);

        if (!id) {
          startupAttemptRef.current = null;
          setStartupPending(false);
          setAbriendo(false);
          aplicarUsuario(null);
          aplicarDb(null);
          return failedOpening();
        }

        startupAttemptRef.current = null;
        setStartupPending(false);
        setInventoryProgress(undefined);
        setLoadingPhase("connection");
        setAbriendo(true);
        const finishMetric = startMeasurement("startup");
        const diagnose = startupStageRecorder();
        const finishTotal = diagnose("total");
        let finishWorkspace: ReturnType<typeof diagnose> | undefined;
        const finishStartup: ReturnType<typeof startMeasurement> = outcome => {
          finishWorkspace?.(outcome);
          finishTotal(outcome);
          return finishMetric(outcome);
        };
        startupMeasurementRef.current = finishStartup;
        try {
          const perfil = await measureStartupStep(diagnose, "profile", () => buscarPerfil(id, controller.signal), controller.signal);
          if (intentoSesionRef.current !== intento) return failedOpening();
          if (!perfil || perfil.id !== id || perfil.is_active !== true) {
            cierreLocalRef.current = true;
            sesionRef.current = null;
            aplicarUsuario(null);
            aplicarDb(null);
            try { await supabase.auth.signOut(); } catch { /* Access is already closed locally. */ }
            return { ok: false, error: "errors.userInactive" };
          }

          if (intentoSesionRef.current !== intento) return failedOpening();
          const actor: Actor = {
            id,
            email: String(perfil.email ?? sesion?.user.email ?? ""),
            fullName: String(perfil.full_name ?? perfil.email ?? "Usuario"),
            role: perfil.role === "admin" ? "admin" : "bodeguero",
          };

          const finishInventory = startSyncMeasurement("inventory");
          try {
            setLoadingPhase("inventory");
            ultimoIntentoCompletoRef.current = Date.now();
            const initialScope = progressiveLoading ? initialDownloadScope(window.location.pathname) : "full";
            const progress = (value: InventoryLoadProgress) => {
              if (intentoSesionRef.current === intento) setInventoryProgress(value);
            };
            const cargada = await measureStartupStep(diagnose, "inventory", () => initialScope === "panel"
              ? pullDb(progress, controller.signal, diagnose, "panel")
              : pullDb(progress, controller.signal, diagnose), controller.signal);
            if (intentoSesionRef.current !== intento) return failedOpening();
            setLoadingPhase("modules");
            aplicarDb(cargada);
            aplicarCobertura(initialScope);
            finishInventory("success");
            guardadoSinConciliarRef.current = false;
          } catch (error) {
            if (intentoSesionRef.current !== intento) return failedOpening();
            finishInventory(typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "error");
            // Entrar con un inventario vacío o incompleto permitiría duplicar seriales:
            // mejor volver al login con un aviso.
            console.error("No se pudo cargar el inventario", error);
            toast.error(t("errors.loadFailed"));
            cierreLocalRef.current = true;
            sesionRef.current = null;
            aplicarUsuario(null);
            aplicarDb(null);
            try { await supabase.auth.signOut(); } catch { /* Access is already closed locally. */ }
            return failedOpening();
          }
          if (intentoSesionRef.current !== intento) return failedOpening();
          // El primer módulo debe estar montado antes de finalizar el inicio.
          if (trackWorkspace) {
            finishWorkspace = diagnose("workspace");
            startupAttemptRef.current = intento;
            setStartupPending(true);
          }
          aplicarUsuario(actor);
          observeLocalReceipt(actor.id);
          if (!trackWorkspace) setLoadingPhase("finish");
          return { ok: true };
        } catch (error) {
          // Si el perfil no se pudo consultar por un fallo temporal, deja la sesión
          // reintentable. No confundas un error de red con una cuenta inactiva.
          if (intentoSesionRef.current === intento) {
            sesionRef.current = undefined;
            console.error("No se pudo verificar el perfil de la sesión", error);
            toast.error(t("errors.loadFailed"));
          }
          return failedOpening();
        } finally {
          if (intentoSesionRef.current === intento) {
            if (!trackWorkspace || startupAttemptRef.current !== intento) {
              finishStartup(userRef.current?.id === id && dbRef.current ? "success" : "error");
              startupMeasurementRef.current = null;
            }
            if (!userRef.current || sesionRef.current !== id) endMonitoringSession();
            setAbriendo(false);
          }
        }
      };
      const task = cargar();
      const current = { id, task };
      aperturaRef.current = current;
      const clear = () => { if (aperturaRef.current === current) aperturaRef.current = null; };
      void task.then(clear, clear);
      return task;
    },
    [aplicarCobertura, aplicarDb, aplicarUsuario, t, trackWorkspace, progressiveLoading],
  );

  useEffect(() => {
    let cancelado = false;

    const intentoInicial = intentoSesionRef.current;
    const authInicial = authIntentRef.current;
    const { data: suscripcion } = supabase.auth.onAuthStateChange((_evento, sesion) => {
      // Explicit password exchange owns its result; the auth callback must not open it a second time.
      if (loginRef.current?.credentialsPending || (_evento === "INITIAL_SESSION" && authIntentRef.current !== authInicial)) return;
      const authIntent = authIntentRef.current;
      // Nunca llamar al cliente dentro del callback: se difiere al siguiente tick.
      setTimeout(() => {
        if (cancelado || authIntentRef.current !== authIntent || loginRef.current?.credentialsPending) return;
        void abrirSesion(sesion).catch((error) => {
          // Evita promesas rechazadas sin manejar durante transiciones de Auth.
          console.error("No se pudo procesar el cambio de sesión", error);
        });
      }, 0);
    });

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!cancelado && authIntentRef.current === authInicial && intentoSesionRef.current === intentoInicial && !loginRef.current && !cierreLocalRef.current) return abrirSesion(data.session);
      })
      .catch((error) => console.error("No se pudo leer la sesión", error))
      .finally(() => {
        // Ahora "ready" tapa la app con la pantalla de carga: debe cerrarse siempre.
        if (!cancelado) setReady(true);
      });

    return () => {
      cancelado = true;
      suscripcion.subscription.unsubscribe();
    };
  }, [abrirSesion]);

  useEffect(
    () => () => {
      if (temporizadorRef.current) clearTimeout(temporizadorRef.current);
    },
    [],
  );

  /**
   * Resincroniza con el servidor (al volver a la app o tras un guardado fallido).
   * La foto del servidor solo se aplica si mientras se descargaba no hubo actividad
   * local; si la hubo (por ejemplo un serial recién escaneado que el servidor aún no
   * tenía), se descarta y se vuelve a intentar: así nunca borra lo que está en pantalla.
   */
  const refrescarInterno = useCallback(async (requestFull = false) => {
    if (!userRef.current || refrescandoRef.current) return;
    refrescandoRef.current = true;
    setSincronizando(true);
    const finishSync = startSyncMeasurement("inventory");
    let syncResult: Parameters<typeof finishSync>[0] = "cancelled";
    const syncSession = intentoSesionRef.current;
    try {
      for (let intento = 0; intento < 3; intento += 1) {
        if (guardadosRef.current > 0) {
          // Se repetirá solo cuando termine el último guardado (ver run).
          refrescoPendienteRef.current = true;
          syncResult = "deferred";
          return;
        }
        const extending = requestFull && coverageRef.current === "panel";
        // Extend only after a successful panel catch-up on an authenticated realtime channel.
        // Otherwise obtain a fresh full snapshot before exposing operational actions.
        const scope: DownloadScope = extending
          ? (panelRealtimeConfirmedRef.current && realtimeConectadoRef.current && !refrescoPendienteRef.current && !guardadoSinConciliarRef.current ? "deferred" : "full")
          : coverageRef.current === "panel" ? "panel" : "full";
        refrescoPendienteRef.current = false;
        const versionInicial = versionRef.current;
        const realtimeEpoch = realtimeEpochRef.current;
        const sesionInicial = intentoSesionRef.current;
        bloqueosRef.current += 1;
        let aplicada = false;
        const incident = startIncident("synchronization");
        try {
          ultimoIntentoCompletoRef.current = Date.now();
          const signal = descargaSesionRef.current?.signal;
          const servidor = scope === "full" ? await pullDb(undefined, signal) : await pullDb(undefined, signal, undefined, scope);
          if (intentoSesionRef.current !== sesionInicial || !userRef.current) return;
          // If realtime was lost during extension, retry with a complete snapshot instead of merging stale data.
          if (scope === "deferred" && (!realtimeConectadoRef.current || !panelRealtimeConfirmedRef.current || realtimeEpochRef.current !== realtimeEpoch)) continue;
          if (versionRef.current === versionInicial && guardadosRef.current === 0) {
            if (scope === "deferred" && !dbRef.current) return;
            aplicarDb(scope === "deferred" ? mergeDeferredCollections(dbRef.current!, servidor) : servidor);
            aplicarCobertura(scope === "panel" ? "panel" : "full");
            panelRealtimeConfirmedRef.current = scope === "panel" && realtimeConectadoRef.current && realtimeEpochRef.current === realtimeEpoch;
            guardadoSinConciliarRef.current = false;
            fallosDescargaRef.current = 0;
            setSincronizacionPendiente(false);
            aplicada = true;
            syncResult = "success";
          }
        } catch (error) {
          // La copia local puede estar adelantada si el guardado anterior falló.
          // Conserva la necesidad de resincronizar para reintentar al volver la conexión
          // o cuando el usuario regrese a la pestaña; no dejes el estado como "al día".
          if (intentoSesionRef.current !== sesionInicial || !userRef.current) return;
          refrescoPendienteRef.current = true;
          panelRealtimeConfirmedRef.current = false;
          fallosDescargaRef.current = Math.min(5, fallosDescargaRef.current + 1);
          setSincronizacionPendiente(true);
          syncResult = typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "error";
          incident("operation");
          console.error("No se pudo resincronizar el inventario", error);
          return;
        } finally {
          liberarBloqueo();
        }
        if (aplicada) return;
      }
      refrescoPendienteRef.current = true;
      setSincronizacionPendiente(true);
      syncResult = "deferred";
    } finally {
      finishSync(syncSession === intentoSesionRef.current ? syncResult : "cancelled");
      if (syncSession === intentoSesionRef.current) {
        observeSyncPending(refrescoPendienteRef.current || guardadoSinConciliarRef.current);
        refrescandoRef.current = false;
        setSincronizando(false);
      }
    }
  }, [aplicarCobertura, aplicarDb, liberarBloqueo]);

  const solicitarRefresco = useCallback((requestFull = false): Promise<void> => {
    if (!userRef.current) return Promise.resolve();
    const session = intentoSesionRef.current;
    const existing = refreshFlightRef.current;
    if (existing?.session === session) return existing.task;
    const task = refrescarInterno(requestFull);
    const flight = { session, task };
    refreshFlightRef.current = flight;
    const clear = () => { if (refreshFlightRef.current === flight) refreshFlightRef.current = null; };
    void task.then(clear, clear);
    return task;
  }, [refrescarInterno]);
  const refrescar = useCallback(() => solicitarRefresco(), [solicitarRefresco]);
  const asegurarOperaciones = useCallback((): Promise<boolean> => {
    const actor = userRef.current;
    const session = intentoSesionRef.current;
    const vigente = () => !!actor && userRef.current?.id === actor.id && intentoSesionRef.current === session;
    if (!vigente()) return Promise.resolve(false);
    if (coverageRef.current === "full") return Promise.resolve(true);
    if (typeof navigator !== "undefined" && !navigator.onLine) return Promise.resolve(false);
    const existing = operationalFlightRef.current;
    if (existing?.session === session) return existing.task;
    const task = (async () => {
      const pending = refreshFlightRef.current;
      if (pending?.session === session) await pending.task;
      if (!vigente()) return false;
      if (coverageRef.current === "full") return true;
      await solicitarRefresco(true);
      return vigente() && (coverageRef.current as DataCoverage) === "full";
    })();
    const flight = { session, task };
    operationalFlightRef.current = flight;
    const clear = () => { if (operationalFlightRef.current === flight) operationalFlightRef.current = null; };
    void task.then(clear, clear);
    return task;
  }, [solicitarRefresco]);

  const refrescarAutomaticamente = useCallback(async (motivo: AutomaticRefreshReason) => {
    if (!userRef.current || refrescandoRef.current || !navigator.onLine) return;
    const realtimeSano = realtimeConectadoRef.current && !refrescoPendienteRef.current;
    if (!shouldAutoRefresh(motivo, Date.now(), ultimoIntentoCompletoRef.current, fallosDescargaRef.current, realtimeSano)) return;
    await refrescar();
  }, [refrescar]);

  /** Consulta de emergencia para un IMEI que la copia local aún considera
   * ocupado o inexistente. La lectura es puntual y nunca escribe en Supabase. */
  const refrescarSeriales = useCallback(async (seriales: string[]): Promise<Db | null> => {
    const actor = userRef.current;
    const sesion = intentoSesionRef.current;
    if (!actor || !seriales.length || seriales.some(serial => !serial.trim()) || seriales.length > SERIAL_SNAPSHOT_BATCH_LIMIT) return null;
    const vigente = () => intentoSesionRef.current === sesion && userRef.current?.id === actor.id;
    for (let intento = 0; intento < 3; intento += 1) {
      await turnoAccionRef.current;
      await colaGuardadoRef.current;
      if (!vigente() || !dbRef.current) return null;
      if (guardadosRef.current > 0) continue;
      const version = versionRef.current;
      const base = dbRef.current;
      const canonicos = [...new Set(seriales.map(serial =>
        base.units.find(u => u.serial.toLowerCase() === serial.trim().toLowerCase())?.serial ?? serial.trim()))];
      let fotos: Awaited<ReturnType<typeof pullSerialSnapshots>>;
      try { fotos = await pullSerialSnapshots(canonicos); }
      catch (error) { console.warn("No se pudo verificar el IMEI en el servidor", error); return null; }
      if (!fotos || !vigente()) return null;
      let soltar: () => void = () => undefined;
      const previo = turnoAccionRef.current;
      turnoAccionRef.current = new Promise<void>(resolve => { soltar = resolve; });
      await previo;
      try {
        if (!vigente() || !dbRef.current) return null;
        if (guardadosRef.current > 0 || versionRef.current !== version) continue;
        // Si llegó información nueva mientras se consultaba, volver a leer.
        if (dbRef.current !== base) continue;
        const upsert = <T extends { id: string },>(rows: T[], incoming: T[]): T[] => {
          if (!incoming.length) return rows;
          const map = new Map(incoming.map(row => [row.id, row]));
          const next = rows.map(row => { const replacement = map.get(row.id); map.delete(row.id); return replacement ?? row; });
          return [...next, ...map.values()];
        };
        const unidades = new Set(fotos.map(foto => foto.unit.id));
        const siguiente: Db = {
          ...base,
          units: upsert(base.units, fotos.map(foto => foto.unit)),
          products: upsert(base.products, fotos.map(foto => foto.product)),
          orders: upsert(base.orders, fotos.flatMap(foto => foto.orders)),
          orderItems: upsert(base.orderItems, fotos.flatMap(foto => foto.lines)),
          orderItemUnits: upsert(base.orderItemUnits.filter(a => !unidades.has(a.unitId)), fotos.flatMap(foto => foto.assignments)),
        };
        // Invalida una descarga completa anterior a esta consulta, sin perder otras filas.
        versionRef.current += 1;
        aplicarDb(siguiente);
        return siguiente;
      } finally { soltar(); }
    }
    return null;
  }, [aplicarDb]);

  const refrescarSerial = useCallback((serial: string): Promise<Db | null> =>
    refrescarSeriales([serial]), [refrescarSeriales]);

  /** Las pestañas Next del mismo navegador se avisan apenas el servidor confirma.
   * Se consulta la base; no se confía en estados optimistas de otra pestaña. */
  useEffect(() => {
    if (!user?.id || typeof window.BroadcastChannel !== "function") return;
    let canal: BroadcastChannel;
    try { canal = new window.BroadcastChannel("nexora:inventario-confirmado:v1"); }
    catch { return; }
    canalLocalRef.current = canal;
    let cancelado = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pendientes = new Set<string>();
    let completa = false, procesando = false;
    const procesar = async () => {
      timer = undefined;
      if (cancelado || procesando) return;
      procesando = true;
      try {
        const seriales = [...pendientes]; pendientes.clear();
        const todo = completa || seriales.length > SERIAL_SNAPSHOT_BATCH_LIMIT; completa = false;
        if (todo) await refrescar();
        else if (seriales.length && !cancelado) {
          const foto = await refrescarSeriales(seriales);
          if (!foto && !cancelado) await refrescar();
        }
      } finally {
        procesando = false;
        if (!cancelado && (completa || pendientes.size) && !timer) timer = setTimeout(() => void procesar(), 120);
      }
    };
    canal.onmessage = ({ data }) => {
      if (!data || data.userId !== user.id || data.type !== "inventario-confirmado") return;
      if (data.full === true) completa = true;
      else if (Array.isArray(data.serials)) {
        for (const serial of data.serials.slice(0, SERIAL_SNAPSHOT_BATCH_LIMIT + 1)) if (typeof serial === "string" && serial.length <= 128) pendientes.add(serial);
      }
      if (!procesando && !timer) timer = setTimeout(() => void procesar(), 120);
    };
    return () => {
      cancelado = true;
      if (timer) clearTimeout(timer);
      canal.close();
      if (canalLocalRef.current === canal) canalLocalRef.current = null;
    };
  }, [user?.id, refrescar, refrescarSeriales]);

  const run: AppValue["run"] = useCallback(
    async (action, options) => {
      if (!dbRef.current || coverageRef.current !== "full") throw new DomainError("errors.notReady");
      const actor = userRef.current;
      if (!actor) throw new DomainError("errors.notAuthenticated");
      const sesionInicial = intentoSesionRef.current;
      const vigente = () => intentoSesionRef.current === sesionInicial &&
        userRef.current?.id === actor.id && sesionRef.current === actor.id;
      let operation: { actorId: string; key: string; storage: ReceiptStorage } | undefined;
      const verificarEscritura = () => {
        if (!vigente()) throw new DomainError("errors.notAuthenticated");
        if (coverageRef.current !== "full") throw new DomainError("errors.notReady");
        if (guardadoSinConciliarRef.current) throw new DomainError("errors.saveFailed", {
          detalle: detalleTecnico("Hay un guardado pendiente de verificar. Reconecta y actualiza el inventario antes de continuar."),
        });
        if (typeof navigator !== "undefined" && navigator.onLine === false) throw new DomainError("errors.saveFailed", {
          detalle: detalleTecnico("Sin conexión. No se envió ninguna operación; conserva la captura y vuelve a intentarlo al reconectar."),
        });
        try {
          const journal = currentOperationJournal(actor.id);
          if (operation && operation.key !== journal.key) throw new Error("Cambió el espacio de trabajo.");
          if (readOperationReceipt(journal.storage, journal.key)) {
            throw new Error("Hay una operación pendiente de revisar en este espacio de trabajo.");
          }
          operation = { actorId: actor.id, ...journal };
        } catch (error) {
          throw new DomainError("errors.saveFailed", {
            detalle: detalleTecnico(error instanceof Error ? error.message : "No se pudo acceder al comprobante local."),
          });
        }
      };

      setGuardando((n) => n + 1);
      try {
        // Turno: cada acción parte del inventario que dejó la anterior (sin perder cambios
        // cuando llegan varias muy seguidas).
        let soltarTurno: () => void = () => undefined;
        const turnoPrevio = turnoAccionRef.current;
        turnoAccionRef.current = new Promise<void>((resolver) => {
          soltarTurno = resolver;
        });
        await turnoPrevio;

        let actual!: Db;
        let borrador!: Db;
        let resultado!: Awaited<ReturnType<typeof action>>;
        // Recepciones grandes no deben desaparecer de la pantalla ANTES
        // de que la base confirme sus 1.350 unidades.
        let liberarDespuesDeGuardar = false;
        let turnoOcupado = false;
        try {
          verificarEscritura();
          const base = dbRef.current;
          if (!base) throw new DomainError("errors.notReady");
          actual = base;
          borrador = cloneDb(base);
          // La acción valida el negocio aquí mismo; si falla, no se toca nada.
          resultado = await action(borrador, actor);
          verificarEscritura();

          // Para recepciones de muchas unidades, esperar la confirmación real
          // del servidor antes de retirar las capturas o mostrar "confirmada".
          liberarDespuesDeGuardar = options?.deferOptimistic === true;
          if (!liberarDespuesDeGuardar) {
            aplicarDb(borrador);
            versionRef.current += 1;
          }
          guardadosRef.current += 1;
          bloqueosRef.current += 1;
          // Mantener el turno hasta resolver el guardado, incluso si la vista es optimista.
          turnoOcupado = true;
        } finally {
          if (!turnoOcupado) soltarTurno();
        }

        let fallo: DomainError | null = null;
        const saveIncident = startIncident("server-write");
        const finishSave = startSyncMeasurement("save");
        try {
          // Los guardados salen de uno en uno y en orden.
          const tarea = colaGuardadoRef.current.then(() => {
            verificarEscritura();
            if (!operation) throw new DomainError("errors.saveFailed");
            return pushDb(actual, borrador, operation);
          });
          colaGuardadoRef.current = tarea.catch(() => undefined);
          await tarea;
          if (!vigente()) throw new DomainError("errors.notAuthenticated");
          finishSave("success");
          // La notificación solo sale después del COMMIT, jamás al editar un borrador.
          if (canalLocalRef.current && userRef.current?.id === actor.id) {
            try {
              const serials = serialesModificados(actual, borrador);
              if (serials.length) canalLocalRef.current.postMessage({ type: "inventario-confirmado", userId: actor.id,
                ...(serials.length > SERIAL_SNAPSHOT_BATCH_LIMIT ? { full: true } : { serials }) });
            } catch { /* Realtime y la consulta puntual siguen disponibles. */ }
          }
        } catch (error) {
          finishSave(!vigente() ? "cancelled" : typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "error");
          if (vigente()) saveIncident("operation");
          console.error("No se pudo guardar en el servidor", error);
          fallo =
            error instanceof DomainError
              ? error
              : new DomainError("errors.saveFailed", {
                  detalle: detalleTecnico(error instanceof Error ? error.message : String(error)),
                });
        } finally {
          try {
            if (vigente()) {
              if (fallo) {
                guardadoSinConciliarRef.current = true;
                setSincronizacionPendiente(true);
                // Nunca conservar una confirmación optimista tras un rechazo.
                if (!liberarDespuesDeGuardar) aplicarDb(actual);
                refrescoPendienteRef.current = true;
              } else if (liberarDespuesDeGuardar) {
                aplicarDb(borrador);
              }
              observeLocalReceipt(actor.id);
              observeSyncPending(refrescoPendienteRef.current || guardadoSinConciliarRef.current);
            }
            guardadosRef.current -= 1;
            versionRef.current += 1;
            // Aplicar cambios remotos acumulados antes de liberar el siguiente turno.
            liberarBloqueo();
            if (guardadosRef.current === 0 && refrescoPendienteRef.current) {
              void refrescar();
            }
          } finally {
            soltarTurno();
          }
        }

        if (fallo) throw fallo;
        return resultado;
      } finally {
        setGuardando((n) => n - 1);
      }
    },
    [aplicarDb, liberarBloqueo, refrescar],
  );

  /** Preparado para la interfaz de recuperación de la siguiente subfase.
   * La revisión comparte el turno de escritura y no repite la captura. */
  const leerOperacionPendiente = useCallback((): OperationReceipt | null => {
    const actor = userRef.current;
    if (!actor || sesionRef.current !== actor.id) return null;
    const journal = currentOperationJournal(actor.id);
    return readOperationReceipt(journal.storage, journal.key);
  }, []);

  const revisarOperacionPendiente = useCallback(async (): Promise<OperationReceipt | null> => {
    const actor = userRef.current;
    if (!actor || sesionRef.current !== actor.id) throw new DomainError("errors.notAuthenticated");
    const session = intentoSesionRef.current;
    if (coverageRef.current !== "full" && !await asegurarOperaciones()) throw new DomainError("errors.notReady");
    if (session !== intentoSesionRef.current || userRef.current?.id !== actor.id) throw new DomainError("errors.notAuthenticated");
    const journal = currentOperationJournal(actor.id);
    const recoveryIncident = startIncident("recovery");
    const finishReceipt = startSyncMeasurement("receipt");
    const vigente = () => intentoSesionRef.current === session && sesionRef.current === actor.id &&
      userRef.current?.id === actor.id && currentOperationJournal(actor.id).key === journal.key;
    let soltar: () => void = () => undefined;
    const anterior = turnoAccionRef.current;
    turnoAccionRef.current = new Promise<void>(resolve => { soltar = resolve; });
    await anterior;
    try {
      comprobanteRevisadoRef.current = null;
      if (!vigente()) throw new DomainError("errors.notAuthenticated");
      if (!navigator.onLine) throw new DomainError("errors.saveFailed", { detalle: detalleTecnico("Reconecta para verificar el guardado.") });
      const receipt = await recuperarOperacionPendiente(actor.id, journal);
      if (!vigente()) throw new DomainError("errors.notAuthenticated");
      if (!receipt) { finishReceipt("deferred"); observeLocalReceipt(actor.id); return null; }
      // Primero obtener una foto posterior a la resolución, nunca liberar la escritura
      // por una descarga que pudo iniciarse antes de la confirmación/cancelación.
      guardadoSinConciliarRef.current = true;
      setSincronizacionPendiente(true);
      versionRef.current += 1;
      await refrescar();
      if (!vigente()) throw new DomainError("errors.notAuthenticated");
      if (guardadoSinConciliarRef.current || refrescandoRef.current) {
        throw new DomainError("errors.saveFailed", { detalle: detalleTecnico("El comprobante está resuelto, pero falta actualizar el inventario. Vuelve a revisar.") });
      }
      comprobanteRevisadoRef.current = { session, key: journal.key, id: receipt.operationId };
      finishReceipt("success");
      observeLocalReceipt(actor.id);
      return receipt;
    } catch (error) {
      finishReceipt(intentoSesionRef.current !== session ? "cancelled" : typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "error");
      if (intentoSesionRef.current === session && sesionRef.current === actor.id) observeLocalReceipt(actor.id);
      if (intentoSesionRef.current === session && sesionRef.current === actor.id) recoveryIncident(typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "operation");
      throw error;
    } finally {
      soltar();
    }
  }, [refrescar, asegurarOperaciones]);

  const reconocerOperacionPendiente = useCallback((operationId: string): boolean => {
    const actor = userRef.current;
    const revisado = comprobanteRevisadoRef.current;
    if (!actor || sesionRef.current !== actor.id || !revisado ||
      revisado.session !== intentoSesionRef.current || revisado.id !== operationId ||
      guardadosRef.current > 0 || guardadoSinConciliarRef.current || refrescandoRef.current) return false;
    const journal = currentOperationJournal(actor.id);
    if (journal.key !== revisado.key) return false;
    const acknowledged = acknowledgeOperationReceipt(journal.storage, journal.key, operationId);
    if (acknowledged) comprobanteRevisadoRef.current = null;
    observeLocalReceipt(actor.id);
    return acknowledged;
  }, []);

  const reintentarSesionOInventario = useCallback(async (motivo: "online" | "foreground" | "focus") => {
    if (cierreLocalRef.current || loginRef.current || (!userRef.current && aperturaRef.current?.id)) return;
    const authIntent = authIntentRef.current;
    const intento = intentoSesionRef.current;
    if (userRef.current) {
      if (motivo === "online") await refrescar();
      else await refrescarAutomaticamente(motivo);
      return;
    }
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (data.session && !loginRef.current && !cierreLocalRef.current && authIntentRef.current === authIntent && intentoSesionRef.current === intento) await abrirSesion(data.session);
    } catch (error) {
      console.warn("No se pudo reintentar la sesión tras recuperar la conexión.", error);
    }
  }, [abrirSesion, refrescar, refrescarAutomaticamente]);

  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === "visible") void reintentarSesionOInventario("foreground");
    };
    const alEnfocar = () => {
      if (document.visibilityState === "visible") void reintentarSesionOInventario("focus");
    };
    const alRecuperarConexion = () => { observeConnection(true); void reintentarSesionOInventario("online"); };
    const alPerderConexion = () => observeConnection(false);
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("online", alRecuperarConexion);
    window.addEventListener("offline", alPerderConexion);
    window.addEventListener("focus", alEnfocar);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("online", alRecuperarConexion);
      window.removeEventListener("offline", alPerderConexion);
      window.removeEventListener("focus", alEnfocar);
    };
  }, [reintentarSesionOInventario]);

  const login = useCallback<AppValue["login"]>(async (email, password) => {
    // Only one explicit password exchange at a time, including repeated submit events.
    if (loginRef.current || userRef.current || aperturaRef.current?.id) return failedOpening();
    const request = { credentialsPending: true };
    loginRef.current = request;
    const authIntent = ++authIntentRef.current;
    try {
      // An older remote sign-out must finish before a fresh password exchange starts.
      if (cierreRemotoRef.current) await cierreRemotoRef.current;
      if (authIntentRef.current !== authIntent) return failedOpening();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authIntentRef.current !== authIntent) {
        // A local logout during password exchange must not restore access.
        if (!error && cierreLocalRef.current) await supabase.auth.signOut();
        return failedOpening();
      }
      if (error) return { ok: false, error: traducirErrorAuth(error.message) };
      if (!data.session || !data.user || data.session.user.id !== data.user.id) return failedOpening();

      request.credentialsPending = false;
      cierreLocalRef.current = false;
      // One authoritative profile check inside the shared opening; no preflight duplicate.
      const result = await abrirSesion(data.session);
      return authIntentRef.current === authIntent && (!result.ok || (userRef.current?.id === data.user.id && dbRef.current)) ? result : failedOpening();
    } catch {
      return failedOpening();
    } finally {
      if (loginRef.current === request) loginRef.current = null;
    }
  }, [abrirSesion]);

  const logout = useCallback(async () => {
    // Una carga de sesión pendiente ya no debe poder volver a autenticar la interfaz.
    cierreLocalRef.current = true;
    authIntentRef.current += 1;
    aperturaRef.current = null;
    refreshFlightRef.current = null;
    operationalFlightRef.current = null;
    refrescandoRef.current = false;
    panelRealtimeConfirmedRef.current = false;
    aplicarCobertura("none");
    setSincronizando(false);
    startupMeasurementRef.current?.("cancelled");
    startupMeasurementRef.current = null;
    endMonitoringSession();
    intentoSesionRef.current += 1;
    descargaSesionRef.current?.abort();
    descargaSesionRef.current = null;
    startupAttemptRef.current = null;
    setStartupPending(false);
    sesionRef.current = null;
    realtimeConectadoRef.current = false;
    pendientesRef.current = [];
    comprobanteRevisadoRef.current = null;
    setSincronizacionPendiente(false);
    setAbriendo(false);
    // Ocultar datos antes de esperar una petición de red que podría no responder.
    aplicarUsuario(null);
    aplicarDb(null);
    if (!cierreRemotoRef.current) {
      cierreRemotoRef.current = (async () => {
        try {
          const { error } = await supabase.auth.signOut();
          if (error) console.error("No se pudo invalidar la sesión remota", error.message);
        } catch (error) {
          console.error("No se pudo invalidar la sesión remota", error);
        }
      })();
    }
    const closing = cierreRemotoRef.current;
    await closing;
    if (cierreRemotoRef.current === closing) cierreRemotoRef.current = null;
  }, [aplicarCobertura, aplicarDb, aplicarUsuario]);

  /** Comprueba el estado real del empleado y sincroniza el rol sin recargar la app. */
  const validarPerfilSesion = useCallback(async () => {
    const actorInicial = userRef.current;
    if (!actorInicial || comprobandoPerfilRef.current) return;

    comprobandoPerfilRef.current = true;
    const intento = intentoSesionRef.current;
    try {
      const perfil = await consultarPerfilSesion(actorInicial.id);
      if (
        intento !== intentoSesionRef.current ||
        userRef.current?.id !== actorInicial.id
      ) {
        return;
      }

      // Una fila invisible por RLS o una cuenta desactivada no puede conservar la sesión.
      if (!perfil || perfil.id !== actorInicial.id || perfil.is_active !== true) {
        toast.error(t("errors.userInactive"));
        await logout();
        return;
      }

      const actorActual = userRef.current;
      if (!actorActual || actorActual.id !== actorInicial.id) return;

      const effectiveRole = perfil.role === "admin" ? "admin" : "bodeguero";
      const actualizado: Actor = {
        id: actorActual.id,
        email: String(perfil.email ?? actorActual.email),
        fullName: String(perfil.full_name ?? perfil.email ?? actorActual.fullName),
        role: effectiveRole,
      };
      if (
        actualizado.email !== actorActual.email ||
        actualizado.fullName !== actorActual.fullName ||
        actualizado.role !== actorActual.role
      ) {
        aplicarUsuario(actualizado);
      }
    } catch (error) {
      // Un fallo temporal de red no equivale a una cuenta desactivada.
      console.warn("No se pudo verificar el perfil; se volverá a intentar.", error);
    } finally {
      comprobandoPerfilRef.current = false;
    }
  }, [aplicarUsuario, logout, t]);

  /** Actualiza permisos inmediatamente por tiempo real y también al volver a la pestaña. */
  useEffect(() => {
    if (!user) return;

    let cancelado = false;
    let desuscribir: (() => void) | undefined;
    let conectado = false;
    const intento = intentoSesionRef.current;
    const vigente = () => !cancelado && intentoSesionRef.current === intento &&
      sesionRef.current === user.id && userRef.current?.id === user.id;
    realtimeConectadoRef.current = false;
    panelRealtimeConfirmedRef.current = false;
    realtimeEpochRef.current += 1;
    observeRealtime("connecting");
    const respaldo = window.setInterval(() => {
      if (vigente() && !conectado && document.visibilityState === "visible") void refrescarAutomaticamente("fallback");
    }, 30_000);

    // La sesión puede haberse aplicado a React antes de que Realtime termine
    // de recibir el JWT. Esperar explícitamente setAuth evita registrar filtros
    // de perfil con el rol anon durante esa pequeña ventana de inicialización.
    void (async () => {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!vigente()) return;

      const sesion = data.session;
      if (!sesion || sesion.user.id !== user.id) {
        console.warn("Tiempo real pendiente: no coincide la sesión con el usuario activo.");
        return;
      }

      await supabase.realtime.setAuth(sesion.access_token);
      if (!vigente()) return;

      desuscribir = suscribirCambios(cambio => { if (vigente()) recibirCambio(cambio); }, {
        incluirAuditoria: user.role === "admin",
        perfilUsuarioId: user.id,
        alCambiarPerfil: () => { if (vigente()) void validarPerfilSesion(); },
        alEstado: (estado) => {
          if (!vigente()) return;
          const estabaConectado = conectado;
          conectado = estado === "SUBSCRIBED";
          if (estabaConectado !== conectado) realtimeEpochRef.current += 1;
          realtimeConectadoRef.current = conectado;
          if (!conectado) panelRealtimeConfirmedRef.current = false;
          observeRealtime(conectado ? "connected" : estado === "CLOSED" ? "closed" : estado === "CHANNEL_ERROR" || estado === "TIMED_OUT" ? "degraded" : "connecting");
          // Realtime no reproduce eventos perdidos antes de reconectar.
          if (conectado && !estabaConectado) void refrescar();
        },
      });
    })().catch((error: unknown) => {
      if (vigente()) { observeRealtime("degraded"); console.warn("No se pudo iniciar tiempo real autenticado.", error); }
    });

    return () => {
      cancelado = true;
      realtimeConectadoRef.current = false;
      panelRealtimeConfirmedRef.current = false;
      realtimeEpochRef.current += 1;
      window.clearInterval(respaldo);
      desuscribir?.();
    };
  }, [user, recibirCambio, validarPerfilSesion, refrescar, refrescarAutomaticamente]);

  /** Respaldo si el evento de perfil no llega: revalida cada minuto y al volver al frente. */
  useEffect(() => {
    if (!user) return;

    const alVolver = () => {
      if (document.visibilityState === "visible") void validarPerfilSesion();
    };
    const intervalo = window.setInterval(() => void validarPerfilSesion(), 60_000);
    document.addEventListener("visibilitychange", alVolver);
    alVolver();

    return () => {
      window.clearInterval(intervalo);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [user?.id, validarPerfilSesion]);

  const value = useMemo<AppValue>(
    () => ({
      db: db ?? DB_VACIA,
      ready,
      user,
      role: user?.role as Role | undefined,
      run,
      aplicarCambios,
      refrescar,
      refrescarSerial,
      leerOperacionPendiente,
      revisarOperacionPendiente,
      reconocerOperacionPendiente,
      estadoConexion: { guardando: guardando > 0, sincronizando, sincronizacionPendiente },
      login,
      logout,
    }),
    [db, ready, user, run, aplicarCambios, refrescar, refrescarSerial, leerOperacionPendiente, revisarOperacionPendiente, reconocerOperacionPendiente, guardando, sincronizando, sincronizacionPendiente, login, logout],
  );

  // Solo se acepta la confirmación de la sesión que abrió el espacio actual.
  const startupSettled = useCallback((outcome: "mounted" | "blocked") => {
    if (startupAttemptRef.current !== intentoSesionRef.current) return;
    startupMeasurementRef.current?.(outcome === "mounted" ? "success" : "error");
    startupMeasurementRef.current = null;
    if (outcome === "blocked") {
      startupAttemptRef.current = null;
      setStartupPending(false);
      return;
    }
    setLoadingPhase("finish");
  }, []);

  // Finalizar después de confirmar el montaje y aplicar la sesión a React.
  // No hay un tiempo mínimo ni un intervalo que avance las etapas.
  useEffect(() => {
    if (!startupPending || loadingPhase !== "finish" || abriendo || !ready || !user || !db) return;
    if (startupAttemptRef.current !== intentoSesionRef.current) return;
    startupAttemptRef.current = null;
    setStartupPending(false);
  }, [startupPending, loadingPhase, abriendo, ready, user, db]);

  const startupValue = useMemo(() => ({ pending: startupPending, settle: startupSettled }), [startupPending, startupSettled]);
  const moduleDataValue = useMemo(() => ({ coverage, ensureOperational: asegurarOperaciones }), [coverage, asegurarOperaciones]);

  if (user && !db) {
    return <LoadingScreen message={t("app.loadingInventory")} phase={loadingPhase} inventoryProgress={inventoryProgress} />;
  }

  // La pantalla de carga se dibuja encima (sin desmontar la app) al abrir y al
  // iniciar sesión: así el formulario de acceso conserva sus mensajes de error.
  const cargando = !ready || abriendo || startupPending;

  return (
    <AppContext.Provider value={value}>
      <ModuleDataContext.Provider value={moduleDataValue}>
      <StartupContext.Provider value={startupValue}>
      {children}
      {cargando ? (
        <LoadingScreen message={t("app.loadingInventory")} phase={loadingPhase} inventoryProgress={inventoryProgress} />
      ) : null}
      <BusyIndicator active={guardando > 0} />
      </StartupContext.Provider>
      </ModuleDataContext.Provider>
    </AppContext.Provider>
  );
};
