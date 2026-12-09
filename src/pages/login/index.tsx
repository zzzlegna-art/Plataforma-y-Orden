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
  { icon: ScanBarcode, key: "recepcion", title: "Recepción" },
  { icon: Boxes, key: "inventario", title: "Inventario" },
  { icon: ClipboardList, key: "pedidos", title: "Pedidos" },
  { icon: ShieldCheck, key: "garantias", title: "Garantías" },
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
    <div className="nx-login-premium nx-login-scroll">
      <svg className="nx-login-waves" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="nx-login-wave-top" x1="0" y1="0" x2=".8" y2="1"><stop stopColor="var(--nx-wave-pale)"/><stop offset=".63" stopColor="var(--nx-wave-blue)"/><stop offset="1" stopColor="var(--nx-wave-cyan)"/></linearGradient>
          <linearGradient id="nx-login-wave-bottom" x1=".1" y1="1" x2=".9" y2="0"><stop stopColor="var(--nx-wave-blue)"/><stop offset=".65" stopColor="var(--nx-wave-cyan)"/><stop offset="1" stopColor="var(--nx-wave-pale)"/></linearGradient>
        </defs>
        <path d="M960 0H1600V260C1415 215 1320 140 1220 0Z" fill="url(#nx-login-wave-top)" opacity=".58"/>
        <path d="M1090 0H1600V237C1430 183 1360 102 1300 0Z" fill="url(#nx-login-wave-top)" stroke="var(--nx-wave-edge)" strokeWidth="1.3"/>
        <path d="M0 685C170 802 270 837 410 900H0Z" fill="url(#nx-login-wave-bottom)" opacity=".55"/>
        <path d="M0 808C128 763 235 817 326 900H0Z" fill="url(#nx-login-wave-bottom)" stroke="var(--nx-wave-edge)" strokeWidth="1.5"/>
      </svg>
      <svg className="nx-login-waves-mobile" viewBox="0 0 400 850" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="nx-mobile-wave-top" x1="0" y1="0" x2="1" y2=".9"><stop stopColor="var(--nx-wave-pale)"/><stop offset=".65" stopColor="var(--nx-wave-blue)"/><stop offset="1" stopColor="var(--nx-wave-cyan)"/></linearGradient>
          <linearGradient id="nx-mobile-wave-bottom" x1="0" y1="1" x2="1" y2="0"><stop stopColor="var(--nx-wave-blue)"/><stop offset=".6" stopColor="var(--nx-wave-cyan)"/><stop offset="1" stopColor="var(--nx-wave-pale)"/></linearGradient>
        </defs>
        <path d="M150 0H400V192C330 123 221 105 150 0Z" fill="url(#nx-mobile-wave-top)" opacity=".52"/>
        <path d="M185 0H400V155C304 124 246 88 185 0Z" fill="url(#nx-mobile-wave-top)" stroke="var(--nx-wave-edge)" strokeWidth=".8"/>
        <path d="M0 737C77 783 153 808 242 850H0Z" fill="url(#nx-mobile-wave-bottom)" opacity=".48"/>
        <path d="M0 793C77 776 131 810 185 850H0Z" fill="url(#nx-mobile-wave-bottom)" stroke="var(--nx-wave-edge)" strokeWidth=".8"/>
      </svg>
      <header className="nx-login-toolbar">
        <span className="nx-login-wordmark" role="img" aria-label="Nexora">
          <img src="/branding/nexora-wordmark-light.png?v=emerald-20261209" alt="" width="415" height="92" className="nx-login-wordmark-light" draggable={false}/>
          <img src="/branding/nexora-wordmark-dark.png?v=emerald-20261209" alt="" width="415" height="92" className="nx-login-wordmark-dark" draggable={false}/>
        </span>
        <ThemeToggle />
      </header>

      <main className="nx-login-stage">
        <section className="nx-login-story" aria-label="Nexora, plataforma de operaciones">
          <div className="nx-login-story-top">
            <span className="nx-login-workspace-label">GESTIÓN OPERATIVA</span>
            <h2 className="nx-login-headline">Todo <span>conectado.</span></h2>
            <p className="nx-login-story-description">El inventario, los pedidos y las garantías de tu empresa en un solo lugar.</p>
          </div>
          <div className="nx-login-network" aria-label="Módulos conectados en Nexora">
            <svg className="nx-login-network-lines" viewBox="0 0 600 300" aria-hidden="true">
              <defs><linearGradient id="nx-login-ring" x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--nx-orbit-blue)"/><stop offset=".5" stopColor="var(--nx-orbit-cyan)"/><stop offset="1" stopColor="var(--nx-orbit-blue)"/></linearGradient></defs>
              <circle cx="300" cy="150" r="136" className="nx-login-network-orbit" stroke="url(#nx-login-ring)"/>
              {[[300,14],[436,150],[300,286],[164,150]].map(([cx,cy])=><circle key={cx+":"+cy} className="nx-login-network-dot" cx={cx} cy={cy} r="4.5"/>)}
            </svg>
            <div className="nx-login-network-center" aria-hidden="true">
              <div className="nx-login-network-core"><BrandLogo variant="symbol" className="nx-login-core-logo" alt=""/></div>
            </div>
            {MODULES.map(module=>(
              <div key={module.key} className={`nx-login-module nx-login-module-${module.key}`}>
                <module.icon aria-hidden="true" />
                <span>{module.title}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="nx-login-access" aria-labelledby="login-title">
          <div className="nx-login-access-inner">
            <div className="nx-login-access-intro">
              <span className="nx-login-access-label"><ShieldCheck aria-hidden="true" /> Acceso privado</span>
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
                      placeholder="tu@empresa.com"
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
                      placeholder="••••••••"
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
