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
    <div className="nx-login-premium nx-login-scroll nx-login-emerald nx-login-luxe">
      <svg className="nx-login-waves" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="nx-login-wave" x1="0" y1="0" x2="1" y2=".9"><stop stopColor="var(--nx-wave-deep)"/><stop offset=".52" stopColor="var(--nx-wave-mid)"/><stop offset="1" stopColor="var(--nx-wave-light)"/></linearGradient>
          <linearGradient id="nx-login-wave-silk" x1="0" y1=".2" x2="1" y2="1"><stop stopColor="var(--nx-wave-mid)" stopOpacity=".85"/><stop offset=".56" stopColor="var(--nx-luxe-glint)" stopOpacity=".54"/><stop offset="1" stopColor="var(--nx-wave-light)" stopOpacity=".06"/></linearGradient>
          <linearGradient id="nx-login-wave-rim" x1="0" y1=".2" x2="1" y2=".6"><stop stopColor="var(--nx-wave-edge)" stopOpacity=".2"/><stop offset=".48" stopColor="var(--nx-luxe-glint)"/><stop offset="1" stopColor="var(--nx-wave-edge)" stopOpacity=".12"/></linearGradient>
        </defs>
        <path d="M0 0H665C445 28 294 149 0 198Z" fill="url(#nx-login-wave-silk)" opacity=".65"/>
        <path d="M0 0H535C326 35 169 124 0 164Z" fill="url(#nx-login-wave)"/>
        <path d="M0 164C169 124 326 35 535 0" stroke="url(#nx-login-wave-rim)" strokeWidth="2" fill="none"/>
        <path d="M0 119C147 91 226 32 340 0" stroke="url(#nx-login-wave-rim)" strokeWidth="1" fill="none" opacity=".7"/>
        <path d="M560 900C917 797 1120 930 1600 680V900Z" fill="url(#nx-login-wave-silk)" opacity=".65"/>
        <path d="M935 900C1195 859 1411 802 1600 753V900Z" fill="url(#nx-login-wave)"/>
        <path d="M935 900C1195 859 1411 802 1600 753" stroke="url(#nx-login-wave-rim)" strokeWidth="2" fill="none"/>
        <path d="M1250 900C1370 872 1500 845 1600 820" stroke="url(#nx-login-wave-rim)" strokeWidth="1" fill="none" opacity=".65"/>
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
              <span className="nx-login-ambient-halo" aria-hidden="true" />
              <span className="nx-login-floor-glow" aria-hidden="true" />
              <div className="nx-login-network-core"><BrandLogo variant="symbol" className="nx-login-core-logo" alt="Nexora"/></div>
              <span className="nx-login-levitation-light" aria-hidden="true" />
              <svg className="nx-login-pedestal" viewBox="0 0 280 100" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="nx-pedestal-metal" x1="0" y1="0" x2="1" y2="0"><stop stopColor="var(--nx-metal-shadow)"/><stop offset=".18" stopColor="var(--nx-metal-light)"/><stop offset=".42" stopColor="var(--nx-metal-mid)"/><stop offset=".67" stopColor="var(--nx-metal-light)"/><stop offset="1" stopColor="var(--nx-metal-shadow)"/></linearGradient>
                  <linearGradient id="nx-pedestal-face" x1="0" y1="0" x2="1" y2="0"><stop stopColor="var(--nx-base-deep)"/><stop offset=".24" stopColor="var(--nx-base-top)"/><stop offset=".53" stopColor="var(--nx-base-deep)"/><stop offset=".76" stopColor="var(--nx-base-top)"/><stop offset="1" stopColor="var(--nx-base-deep)"/></linearGradient>
                  <linearGradient id="nx-pedestal-top" x1="0" y1="0" x2=".7" y2="1"><stop stopColor="var(--nx-metal-light)"/><stop offset=".45" stopColor="var(--nx-base-top)"/><stop offset="1" stopColor="var(--nx-base-deep)"/></linearGradient>
                  <radialGradient id="nx-pedestal-light"><stop stopColor="var(--nx-luxe-glint)"/><stop offset=".38" stopColor="var(--nx-base-edge)" stopOpacity=".7"/><stop offset="1" stopColor="var(--nx-base-top)" stopOpacity="0"/></radialGradient>
                </defs>
                <ellipse cx="140" cy="88" rx="122" ry="10" fill="var(--nx-base-deep)" opacity=".24"/>
                <path d="M9 60v17c0 13 59 21 131 21s131-8 131-21V60Z" fill="url(#nx-pedestal-metal)" stroke="var(--nx-metal-shadow)" strokeWidth=".7"/>
                <ellipse cx="140" cy="60" rx="131" ry="24" fill="url(#nx-pedestal-metal)" stroke="var(--nx-luxe-glint)" strokeWidth="1.1"/>
                <path d="M35 34v24c0 12 47 20 105 20s105-8 105-20V34Z" fill="url(#nx-pedestal-face)" stroke="var(--nx-base-deep)" strokeWidth=".7"/>
                <path d="M35 58c0 12 47 20 105 20s105-8 105-20" stroke="var(--nx-base-edge)" strokeWidth="2.8" className="nx-login-pedestal-edge"/>
                <ellipse cx="140" cy="34" rx="105" ry="23" fill="url(#nx-pedestal-top)" stroke="var(--nx-luxe-glint)" strokeWidth="1.1"/>
                <ellipse cx="140" cy="32" rx="83" ry="15" fill="url(#nx-pedestal-light)" stroke="var(--nx-base-edge)" strokeWidth=".8"/>
              </svg>
            </div>
            {MODULES.map(module=>(
              <div key={module.key} className={`nx-login-module nx-login-module-${module.key}`}>
                <span className="nx-login-module-icon"><module.icon aria-hidden="true" /></span>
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
