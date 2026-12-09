import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, Boxes, ClipboardList, Eye, EyeOff, Lock, Mail, ScanBarcode, ShieldCheck } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

import { InstallAppButton } from "@/components/shared/install-app-button";
import { BrandLogo } from "@/components/shared/brand-logo";
import { PlatformGuide } from "@/components/shared/platform-guide";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { conTransicionCircular } from "@/lib/circular-transition";
import { cn } from "@/lib/utils";
import "./login-premium.css";

const MODULES = [
  { icon: ScanBarcode, key: "recepcion", title: "Recepción", detail: "Ingreso y control" },
  { icon: Boxes, key: "inventario", title: "Inventario", detail: "Existencias en tiempo real" },
  { icon: ClipboardList, key: "pedidos", title: "Pedidos", detail: "Gestión y seguimiento" },
  { icon: ShieldCheck, key: "garantias", title: "Garantías", detail: "Control y servicio técnico" },
];

/** Inicio de sesión. Las cuentas las crea el administrador. */
const Login = () => {
  const { t } = useTranslation();
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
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
    setLoading(true);
    setShowPassword(false);
    setErrorKey(null);
    const result = await login(email, password);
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
    <div className="nx-login-premium nx-login-scroll nx-login-emerald">
      <svg className="nx-login-waves" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="nx-login-wave" x1="0" y1="0" x2=".8" y2="1"><stop stopColor="var(--nx-wave-deep)"/><stop offset=".72" stopColor="var(--nx-wave-mid)"/><stop offset="1" stopColor="var(--nx-wave-light)"/></linearGradient>
        </defs>
        <path d="M0 0H580C310 12 185 146 0 198Z" fill="url(#nx-login-wave)" opacity=".24"/>
        <path d="M0 0H430C243 25 114 129 0 155Z" fill="url(#nx-login-wave)" stroke="var(--nx-wave-edge)" strokeWidth="1.4"/>
        <path d="M850 900C1190 852 1390 825 1600 730V900Z" fill="url(#nx-login-wave)" opacity=".32"/>
        <path d="M1080 900C1280 868 1440 840 1600 795V900Z" fill="url(#nx-login-wave)" stroke="var(--nx-wave-edge)" strokeWidth="1.4"/>
      </svg>
      <svg className="nx-login-waves-mobile" viewBox="0 0 400 850" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="nx-mobile-wave" x1="0" y1="0" x2=".8" y2="1"><stop stopColor="var(--nx-wave-deep)"/><stop offset=".7" stopColor="var(--nx-wave-mid)"/><stop offset="1" stopColor="var(--nx-wave-light)"/></linearGradient></defs>
        <path d="M270 0H400V148C339 110 306 59 270 0Z" fill="url(#nx-mobile-wave)" opacity=".5"/>
        <path d="M0 748C140 785 226 873 400 742V850H0Z" fill="url(#nx-mobile-wave)" opacity=".35"/>
        <path d="M0 793C151 835 246 833 400 778V850H0Z" fill="url(#nx-mobile-wave)" stroke="var(--nx-wave-edge)" strokeWidth="1"/>
      </svg>
      <header className="nx-login-toolbar">
        <div className="nx-login-mobile-brand">
          <BrandLogo variant="horizontal" className="nx-login-mobile-logo" />
          <span>SMART OPERATIONS</span>
        </div>
        <span className="nx-login-secure"><ShieldCheck aria-hidden="true" />Plataforma segura</span>
        <ThemeToggle />
      </header>

      <main className="nx-login-stage">
        <section className="nx-login-story" aria-label="Nexora, plataforma de operaciones">
          <div className="nx-login-story-top">
            <span className="nx-login-workspace-label">GESTIÓN OPERATIVA INTEGRAL</span>
            <h2 className="nx-login-headline">Todo <span>conectado.</span></h2>
            <p className="nx-login-story-description">Gestiona el inventario, los pedidos, las garantías y la operación de tu empresa en un solo lugar.</p>
          </div>
          <div className="nx-login-network" aria-label="Módulos conectados en Nexora">
            <div className="nx-login-network-center">
              <div className="nx-login-network-core"><BrandLogo variant="symbol" className="nx-login-core-logo" alt="Nexora"/></div>
              <svg className="nx-login-pedestal" viewBox="0 0 240 100" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="nx-pedestal-top" x1="0" y1="0" x2=".7" y2="1"><stop stopColor="var(--nx-base-deep)"/><stop offset="1" stopColor="var(--nx-base-top)"/></linearGradient>
                  <linearGradient id="nx-pedestal-face" x1="0" y1="0" x2="1" y2="0"><stop stopColor="var(--nx-base-deep)"/><stop offset=".5" stopColor="var(--nx-base-top)"/><stop offset="1" stopColor="var(--nx-base-deep)"/></linearGradient>
                </defs>
                <path d="M12 37 109 9Q120 5 131 9L228 37V66Q228 73 218 77L131 97Q120 100 109 97L22 77Q12 73 12 66Z" fill="url(#nx-pedestal-face)" stroke="var(--nx-node-border)"/>
                <path d="M12 37Q12 33 22 30L109 8Q120 4 131 8L218 30Q228 33 228 37T218 44L131 67Q120 70 109 67L22 44Q12 41 12 37Z" fill="url(#nx-pedestal-top)" stroke="var(--nx-wave-edge)" strokeWidth="1.5"/>
                <path d="M12 46Q12 50 22 53L109 76Q120 79 131 76L218 53Q228 50 228 46" stroke="var(--nx-base-edge)" strokeWidth="5" strokeLinejoin="round" className="nx-login-pedestal-edge"/>
              </svg>
            </div>
            {MODULES.map(module=>(
              <div key={module.key} className={`nx-login-module nx-login-module-${module.key}`}>
                <module.icon aria-hidden="true" />
                <div className="nx-login-module-copy"><strong>{module.title}</strong><span>{module.detail}</span></div>
              </div>
            ))}
          </div>
        </section>

        <section className="nx-login-access" aria-labelledby="login-title">
          <div className="nx-login-access-inner">
            <div className="nx-login-access-intro">
              <span className="nx-login-access-label"><Lock aria-hidden="true" /> Acceso privado</span>
              <h1 id="login-title" className="nx-login-access-title">{t("auth.title")}</h1>
              <p>Ingresa con tu cuenta de trabajo.</p>
            </div>

            <form onSubmit={onSubmit} className="nx-login-form">
              <div
                key={shakeKey}
                className={cn("nx-login-fields", errorKey && "animate-shake")}
              >
                <div className="nx-login-field-group">
                  <Label htmlFor="email">{t("auth.email")}</Label>
                  <div className="relative">
                    <Mail aria-hidden="true" className="nx-login-input-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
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
                        "nx-login-field pl-9",
                        errorKey && "border-destructive focus-visible:ring-destructive",
                      )}
                    />
                  </div>
                </div>

                <div className="nx-login-field-group">
                  <Label htmlFor="password">{t("auth.password")}</Label>
                  <div className="relative">
                    <Lock aria-hidden="true" className="nx-login-input-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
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
                        "nx-login-field nx-login-password pl-9",
                        errorKey && "border-destructive focus-visible:ring-destructive",
                      )}
                    />
                    <button type="button" className="nx-login-password-toggle" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"} aria-pressed={showPassword} disabled={loading} onClick={()=>setShowPassword(v=>!v)}>
                      {showPassword ? <EyeOff aria-hidden="true"/> : <Eye aria-hidden="true"/>}
                    </button>
                  </div>
                </div>

                {errorKey ? (
                  <p role="alert" className="nx-login-error rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
                    {t(errorKey)}
                  </p>
                ) : null}
              </div>

              <Button
                ref={submitRef}
                type="submit"
                className="nx-login-submit group"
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

            <div className="nx-login-help" aria-label="Ayuda e instalación">
              <PlatformGuide />
              <InstallAppButton variant="hero" soloInstalar />
            </div>
          </div>
        </section>
      </main>

      <footer className="nx-login-footnote">
        <ShieldCheck aria-hidden="true" />
        <span>Datos sincronizados y respaldados en el servidor de tu empresa.</span>
      </footer>
    </div>
  );
};

export default Login;
