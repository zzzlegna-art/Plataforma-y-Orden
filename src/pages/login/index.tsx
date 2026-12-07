import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, Boxes, Lock, Mail, ScanBarcode, ShieldCheck } from "lucide-react";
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

const FEATURES = [
  { icon: ScanBarcode, key: "recepcion", title: "Recepción", description: "Ingreso por serial o IMEI" },
  { icon: Boxes, key: "inventario", title: "Inventario", description: "Trazabilidad de cada unidad" },
  { icon: ShieldCheck, key: "garantias", title: "Garantías", description: "Seguimiento y devoluciones" },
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
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Se incrementa en cada intento fallido: al usarlo como key, React vuelve a montar el
  // bloque de campos y reinicia la animación de "sacudida", incluso si el error es el mismo
  // que el intento anterior (si no, la 2ª vez no habría cambio de estado que la reactive).
  const [shakeKey, setShakeKey] = useState(0);
  const submitRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (user) navigate(from ?? "/panel", { replace: true });
  }, [user, from, navigate]);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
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
      <header className="nx-login-toolbar">
        <BrandLogo variant="horizontal" className="nx-login-logo" />
        <ThemeToggle />
      </header>

      <main className="nx-login-stage">
        <section className="nx-login-story" aria-label="Nexora, plataforma de operaciones">
          <div className="nx-login-story-top">
            <span className="nx-login-workspace-label">PLATAFORMA DE OPERACIONES</span>
            <h2 className="nx-login-headline">{t("auth.heroTitle")}</h2>
            <p className="nx-login-story-description">{t("auth.heroSubtitle")}</p>
          </div>
          <div className="nx-login-workflow">
            <div className="nx-login-workflow-heading">
              <span>Flujo de operación</span>
              <span className="nx-login-workflow-index" aria-hidden="true">01 — 03</span>
            </div>
            <ol className="nx-login-feature-list">
              {FEATURES.map((feature,index) => (
                <li key={feature.key} className="nx-login-feature">
                  <span className="nx-login-feature-icon"><feature.icon aria-hidden="true" /></span>
                  <span className="nx-login-feature-copy">
                    <strong>{feature.title}</strong>
                    <small>{feature.description}</small>
                  </span>
                  <span className="nx-login-feature-number" aria-hidden="true">0{index+1}</span>
                </li>
              ))}
            </ol>
            <div className="nx-login-workflow-end"><span className="nx-login-story-line" aria-hidden="true" /> Una sola plataforma. Toda tu operación.</div>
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
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="••••••••"
                      disabled={loading}
                      className={cn(
                        "nx-login-field pl-9",
                        errorKey && "border-destructive focus-visible:ring-destructive",
                      )}
                    />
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
