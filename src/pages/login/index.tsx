import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, Eye, EyeOff, House, Lock, Mail, X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { useLocation, useNavigate } from "react-router-dom";

import { InstallAppButton } from "@/components/shared/install-app-button";
import { AccessBrand } from "@/components/shared/access-brand";
import { PlatformGuide } from "@/components/shared/platform-guide";
import PublicLanding from "../public";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { conTransicionCircular } from "@/lib/circular-transition";
import { cn } from "@/lib/utils";
import "./access-emerald.css";

/** Inicio de sesión. Las cuentas las crea el administrador. */
const Login = () => {
  const { t } = useTranslation();
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const requested = (location.state as { from?: string } | null)?.from;
  const from = requested?.startsWith("/") && !requested.startsWith("//") && !requested.includes("\\") ? requested : undefined;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
  }, []);
  const close = () => {
    if (loading || closeTimer.current !== null) return;
    if (!window.matchMedia("(max-width: 640px) and (prefers-reduced-motion: no-preference)").matches) {
      navigate("/", { replace: true });
      return;
    }
    setClosing(true);
    closeTimer.current = setTimeout(() => navigate("/", { replace: true }), 200);
  };
  const closeRef = useRef<HTMLButtonElement>(null);
  // Se incrementa en cada intento fallido: al usarlo como key, React vuelve a montar el
  // bloque de campos y reinicia la animación de "sacudida", incluso si el error es el mismo
  // que el intento anterior (si no, la 2ª vez no habría cambio de estado que la reactive).
  const [shakeKey, setShakeKey] = useState(0);
  const submitRef = useRef<HTMLButtonElement>(null);
  // Both layouts have the same visibility control. Mask on leaving the page.
  useEffect(() => {
    const remask = () => { if (document.hidden) setShowPassword(false); };
    document.addEventListener("visibilitychange", remask);
    return () => document.removeEventListener("visibilitychange", remask);
  }, []);

  useEffect(() => {
    if (user) navigate(from ?? "/panel", { replace: true });
  }, [user, from, navigate]);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (closing || closeTimer.current !== null) return;
    setLoading(true);
    setShowPassword(false);
    setErrorKey(null);
    let result: Awaited<ReturnType<typeof login>>;
    try { result = await login(email, password); }
    catch { result = { ok: false, error: "errors.invalidCredentials" }; }
    setLoading(false);
    if (!result.ok) {
      // En móvil el teclado suele tapar los campos justo cuando más importa verlos (el
      // error acaba de aparecer). Se cierra el teclado quitando el foco del campo activo.
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setErrorKey(result.error ?? "errors.invalidCredentials");
      setShakeKey((key) => key + 1);
      return;
    }
    // Misma animación circular que el interruptor de tema, saliendo del botón de entrar.
    conTransicionCircular(submitRef.current, () => navigate(from ?? "/panel", { replace: true }));
  };

  return (
    <>
      <PublicLanding />
      <Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="nx-access-overlay" data-closing={closing ? "true" : undefined}/>
          <Dialog.Content className="nx-popup-theme nx-access-modal" data-closing={closing ? "true" : undefined} onOpenAutoFocus={(event) => { event.preventDefault(); closeRef.current?.focus(); }}
            onEscapeKeyDown={(event) => { if (loading) event.preventDefault(); }}
            onPointerDownOutside={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}>
            <Dialog.Close asChild><button ref={closeRef} className="nx-access-close" type="button" aria-label="Cerrar inicio de sesión" disabled={loading}><X aria-hidden="true"/></button></Dialog.Close>
            <div className="nx-access-brand"><AccessBrand variant="stacked" className="nx-access-logo"/></div>
            <Dialog.Title className="nx-access-title">{t("auth.title")}</Dialog.Title>
            <Dialog.Description className="nx-access-description">Ingresa con tu cuenta de trabajo.</Dialog.Description>
            <form onSubmit={onSubmit} className="nx-access-form">
              <div
                key={shakeKey}
                className={cn("nx-access-fields", errorKey && "animate-shake")}
              >
                <div className="nx-access-field-group">
                  <Label className="sr-only" htmlFor="email">{t("auth.email")}</Label>
                  <div className="relative">
                    <Mail aria-hidden="true" className="nx-access-input-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="Correo electrónico"
                      disabled={loading}
                      className={cn(
                        "nx-access-field pl-9",
                        errorKey && "border-destructive focus-visible:ring-destructive",
                      )}
                    />
                  </div>
                </div>

                <div className="nx-access-field-group">
                  <Label className="sr-only" htmlFor="password">{t("auth.password")}</Label>
                  <div className="relative">
                    <Lock aria-hidden="true" className="nx-access-input-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Contraseña"
                      disabled={loading}
                      className={cn(
                        "nx-access-field nx-access-password pl-9",
                        errorKey && "border-destructive focus-visible:ring-destructive",
                      )}
                    />
                    <button type="button" className="nx-access-password-toggle" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"} aria-pressed={showPassword} disabled={loading} onClick={()=>setShowPassword(v=>!v)}>
                      {showPassword ? <EyeOff aria-hidden="true"/> : <Eye aria-hidden="true"/>}
                    </button>
                  </div>
                </div>

                {errorKey ? (
                  <p role="alert" className="nx-access-error rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
                    {t(errorKey)}
                  </p>
                ) : null}
              </div>

              <details className="nx-access-help-password">
                <summary>¿Olvidaste tu contraseña?</summary>
                <p>Solicita al administrador de tu empresa que restablezca tu contraseña.</p>
              </details>
              <Button
                ref={submitRef}
                type="submit"
                className="nx-access-submit group"
                loading={loading}
              >
                <span className="relative z-10 flex items-center gap-2">
                  {loading ? t("auth.signingIn") : t("auth.signIn")}
                  {loading ? null : (
                    <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1 group-active:translate-x-1" />
                  )}
                </span>
              </Button>
            </form>

            <div className="nx-access-footer">
              <button className="nx-access-home" type="button" onClick={close} disabled={loading}><House aria-hidden="true"/>Volver al Inicio</button>
              <div className="nx-access-tools" aria-label="Ayuda e instalación"><PlatformGuide/><InstallAppButton variant="hero" soloInstalar/></div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
};

export default Login;
