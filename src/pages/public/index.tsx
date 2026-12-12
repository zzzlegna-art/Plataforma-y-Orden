import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ArrowRight, Boxes, ClipboardList, Download, History, House, Layers, LayoutGrid, Package, ScanBarcode, ShieldCheck, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { AccessBrand } from "@/components/shared/access-brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import "./home-emerald.css";
import DesktopLanding from "./desktop-landing";

const MODULES = [
  { icon: Package, title: "Recepción" },
  { icon: Boxes, title: "Inventario" },
  { icon: ScanBarcode, title: "Seriales" },
  { icon: ClipboardList, title: "Pedidos" },
  { icon: Users, title: "Clientes" },
  { icon: ShieldCheck, title: "Garantías" },
];

type HomeSection = "inicio" | "modulos" | "caracteristicas";

/** Targets remain distinct even when the mobile landing is shorter than a full scroll per section. */
const mobileSectionTargets = (root: HTMLDivElement) => {
  const max = Math.max(0, root.scrollHeight - root.clientHeight);
  const top = root.getBoundingClientRect().top;
  const nav = root.querySelector<HTMLElement>(".nx-public-nav");
  const modules = root.querySelector<HTMLElement>("#modulos");
  const details = root.querySelector<HTMLElement>("#caracteristicas");
  const offset = (element: HTMLElement | null) =>
    element ? element.getBoundingClientRect().top - top + root.scrollTop : 0;
  const navOffset = (nav?.offsetHeight ?? 54) + 20;
  const features = Math.min(max, Math.max(max * .65, offset(details) - navOffset));
  const middle = Math.min(features * .55, Math.max(features * .22, offset(modules) - root.clientHeight * .42));
  return { max, middle, features };
};

/** Portada pública sin consultas ni registros operativos. */
const PublicLanding = () => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<HomeSection>("inicio");
  const [mobile, setMobile] = useState(false);
  const clickedWithoutScroll = useRef<HomeSection | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const media = window.matchMedia("(max-width: 760px)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let observer: IntersectionObserver | undefined;
    const update = () => {
      if (!media.matches) { setActive("inicio"); return; }
      const { max, middle, features } = mobileSectionTargets(root);
      if (max < 4) { setActive(clickedWithoutScroll.current ?? "inicio"); return; }
      const y = Math.max(0, root.scrollTop);
      setActive(y <= 3 ? "inicio" : y >= max - 3 || y >= (middle + features) / 2 ? "caracteristicas" : y >= middle / 2 ? "modulos" : "inicio");
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; update(); });
    };
    const setup = () => {
      setMobile(media.matches);
      clickedWithoutScroll.current = null;
      observer?.disconnect();
      observer = undefined;
      const rows = root.querySelectorAll<HTMLElement>(".nx-public-details h2, .nx-public-details p");
      if (media.matches && !reduced.matches && "IntersectionObserver" in window) {
        observer = new IntersectionObserver((entries, instance) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            (entry.target as HTMLElement).dataset.homeRevealed = "true";
            instance.unobserve(entry.target);
          });
        }, { root, rootMargin: "-72px 0px 0px 0px", threshold: .14 });
        rows.forEach((row) => { if (!row.dataset.homeRevealed) observer?.observe(row); });
      } else {
        rows.forEach((row) => { delete row.dataset.homeRevealed; });
      }
      schedule();
    };
    setup();
    root.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    media.addEventListener("change", setup);
    reduced.addEventListener("change", setup);
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : undefined;
    const main = root.querySelector(".nx-public-main");
    resize?.observe(root);
    if (main) resize?.observe(main);
    return () => {
      root.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      media.removeEventListener("change", setup);
      reduced.removeEventListener("change", setup);
      observer?.disconnect();
      resize?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const goTo = (event: MouseEvent<HTMLAnchorElement>, section: HomeSection) => {
    const root = rootRef.current;
    if (!root || !window.matchMedia("(max-width: 760px)").matches || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    const { max, middle, features } = mobileSectionTargets(root);
    if (max < 4) { clickedWithoutScroll.current = section; setActive(section); return; }
    clickedWithoutScroll.current = null;
    const target = section === "inicio" ? 0 : section === "modulos" ? middle : features;
    root.scrollTo({ top: target, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const navClass = (section: HomeSection) => (mobile ? active : "inicio") === section ? "nx-public-nav-active" : undefined;
  const current = (section: HomeSection) => mobile && active === section ? "location" as const : undefined;

  return (
  <div ref={rootRef} className="nx-public-emerald" id="inicio">
    <svg className="nx-public-waves" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="nx-home-wave" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="var(--home-wave-deep)"/><stop offset=".55" stopColor="var(--home-wave-mid)"/><stop offset=".86" stopColor="var(--home-wave-light)"/><stop offset="1" stopColor="var(--home-wave-deep)"/>
        </linearGradient>
        <linearGradient id="nx-home-glass" x1="0" y1="0" x2="1" y2=".8">
          <stop stopColor="var(--home-wave-light)" stopOpacity=".06"/><stop offset=".52" stopColor="var(--home-wave-mid)" stopOpacity=".45"/><stop offset="1" stopColor="var(--home-wave-light)" stopOpacity=".04"/>
        </linearGradient>
        <linearGradient id="nx-home-rim" x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="var(--home-wave-light)" stopOpacity=".06"/><stop offset=".3" stopColor="var(--home-wave-light)" stopOpacity=".6"/><stop offset=".48" stopColor="var(--home-glint)"/><stop offset=".62" stopColor="var(--home-wave-light)"/><stop offset="1" stopColor="var(--home-wave-light)" stopOpacity=".02"/>
        </linearGradient>
        <filter id="nx-home-shine" x="-25%" y="-40%" width="150%" height="180%"><feGaussianBlur stdDeviation="9"/></filter>
      </defs>
      <path d="M0 0H600C458 90 375 108 226 135C111 156 52 213 0 310Z" fill="url(#nx-home-glass)"/>
      <path d="M0 0H550C435 98 332 123 204 141C111 154 45 179 0 224Z" fill="url(#nx-home-wave)" opacity=".88"/>
      <path d="M0 224C45 179 111 154 204 141C332 123 435 98 550 0" fill="none" stroke="url(#nx-home-rim)" strokeWidth="13" filter="url(#nx-home-shine)" className="nx-public-wave-glow"/>
      <path d="M0 224C45 179 111 154 204 141C332 123 435 98 550 0" fill="none" stroke="url(#nx-home-rim)" strokeWidth="2"/>
      <path d="M665 655C903 446 1212 524 1600 230L1600 412C1288 625 1026 584 665 655Z" fill="url(#nx-home-glass)" opacity=".55"/>
      <path d="M1006 596C1248 523 1400 461 1600 266" fill="none" stroke="url(#nx-home-rim)" strokeWidth="2" opacity=".6"/>
      <path d="M0 900V819C152 826 278 855 373 900Z" fill="url(#nx-home-wave)" opacity=".43"/>
      <path d="M690 900C1052 843 1336 847 1600 663V900Z" fill="url(#nx-home-glass)"/>
      <path d="M845 900C1200 851 1441 836 1600 711V900Z" fill="url(#nx-home-wave)" opacity=".9"/>
      <path d="M845 900C1200 851 1441 836 1600 711" fill="none" stroke="url(#nx-home-rim)" strokeWidth="14" filter="url(#nx-home-shine)" className="nx-public-wave-glow"/>
      <path d="M845 900C1200 851 1441 836 1600 711" fill="none" stroke="url(#nx-home-rim)" strokeWidth="2"/>
    </svg>
    <header className="nx-public-nav">
      <nav aria-label="Navegación de Inicio">
        <a href="#inicio" className={navClass("inicio")} aria-current={current("inicio")} onClick={(event) => goTo(event, "inicio")}><House aria-hidden="true"/>Inicio</a>
        <a href="#caracteristicas" className={navClass("caracteristicas")} aria-current={current("caracteristicas")} onClick={(event) => goTo(event, "caracteristicas")}><Layers aria-hidden="true"/>Características</a>
        <a href="#modulos" className={navClass("modulos")} aria-current={current("modulos")} onClick={(event) => goTo(event, "modulos")}><LayoutGrid aria-hidden="true"/>Módulos</a>
      </nav>
      <ThemeToggle/>
    </header>
    <main id="contenido" className="nx-public-main">
      <section className="nx-public-hero" aria-labelledby="titulo-nexora">
        <div className="nx-public-copy">
          <span className="nx-public-rule" aria-hidden="true"/>
          <h1 id="titulo-nexora">Gestión operativa <span>en un solo lugar.</span></h1>
          <p>Organiza y controla tu operación de forma simple, segura y eficiente.</p>
          <Link className="nx-public-cta" to="/login">Iniciar sesión <ArrowRight aria-hidden="true"/></Link>
        </div>
        <div className="nx-public-art">
          <AccessBrand className="nx-public-symbol nx-public-desktop-brand"/>
          <AccessBrand variant="stacked" className="nx-public-mobile-brand"/>
        </div>
      </section>
      <section id="modulos" className="nx-public-modules" aria-label="Módulos de Nexora">
        {MODULES.map(({icon: Icon,title}) => <article key={title}><Icon aria-hidden="true"/><h2>{title}</h2></article>)}
      </section>
      <footer className="nx-public-security"><span aria-hidden="true"/><ShieldCheck aria-hidden="true"/><p>Acceso exclusivo para personal autorizado.</p><span aria-hidden="true"/></footer>
      <section id="caracteristicas" className="nx-public-details" aria-label="Características">
        <h2>Características</h2>
        <div>
          <p><History className="nx-public-feature-icon" aria-hidden="true"/><strong>Trazabilidad</strong><span>Consulta el historial de cada equipo.</span></p>
          <p><Users className="nx-public-feature-icon" aria-hidden="true"/><strong>Acceso por roles</strong><span>Funciones según el perfil autorizado.</span></p>
          <p><Download className="nx-public-feature-icon" aria-hidden="true"/><strong>Exportaciones</strong><span>Reportes PDF y hojas de cálculo.</span></p>
        </div>
      </section>
    </main>
  </div>
  );
};

/** Keep the approved mobile component and its styles intact. */
const ResponsivePublicLanding = () => {
  const [desktop, setDesktop] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(min-width: 761px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(min-width: 761px)");
    const sync = () => setDesktop(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return desktop ? <DesktopLanding /> : <PublicLanding />;
};

export default ResponsivePublicLanding;
