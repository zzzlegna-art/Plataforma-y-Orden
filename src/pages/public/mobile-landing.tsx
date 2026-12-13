import { useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { ArrowRight, Boxes, ChartNoAxesColumnIncreasing, ClipboardList, House, Layers, LayoutGrid, Menu, Package, ScanBarcode, ShieldCheck, Users, Workflow, X, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { BrandLogo } from "@/components/shared/brand-logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import "./home-mobile.css";

const nodes = [
  { name: "Recepción", icon: Package, x: 27, y: 20, path: "M 300 200 C 260 200 260 80 162 80" },
  { name: "Inventario", icon: Boxes, x: 66, y: 15, path: "M 300 200 C 350 198 332 60 396 60" },
  { name: "Seriales", icon: ScanBarcode, x: 87, y: 42, path: "M 300 200 C 402 200 421 168 522 168" },
  { name: "Pedidos", icon: ClipboardList, x: 27, y: 82, path: "M 300 200 C 238 210 250 328 162 328" },
  { name: "Clientes", icon: Users, x: 72, y: 78, path: "M 300 200 C 365 200 360 312 432 312" },
  { name: "Garantías", icon: ShieldCheck, x: 12, y: 52, path: "M 300 200 C 220 200 150 208 72 208" },
] as const;

const features = [
  { icon: Zap, title: "Eficiencia", description: "Operaciones más ágiles." },
  { icon: ChartNoAxesColumnIncreasing, title: "Control", description: "Información centralizada." },
  { icon: ShieldCheck, title: "Seguridad", description: "Acceso por roles." },
  { icon: Layers, title: "Trazabilidad", description: "Historial de cada equipo." },
] as const;


type Section = "inicio" | "caracteristicas" | "modulos";
const navigation = [
  { section: "inicio", label: "Inicio", icon: House },
  { section: "caracteristicas", label: "Características", icon: Layers },
  { section: "modulos", label: "Módulos", icon: LayoutGrid },
] as const;

/** Rounded isometric slab with separately drawn top and extruded side faces. */
function OperationTile({core = false}: {core?: boolean}) {
  const id = useId();
  const top = "M68 13 Q80 6 92 13 L143 43 Q155 50 155 57 Q155 64 143 71 L92 101 Q80 108 68 101 L17 71 Q5 64 5 57 Q5 50 17 43 Z";
  const side = "M5 57 Q5 64 17 71 L68 101 Q80 108 92 101 L143 71 Q155 64 155 57 L155 72 Q155 79 143 86 L92 116 Q80 123 68 116 L17 86 Q5 79 5 72 Z";
  return (
    <svg className={"nx-mobile-slab" + (core ? " nx-mobile-slab-core" : "")} viewBox="0 0 160 130" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + "-top"} x1="15%" y1="0%" x2="85%" y2="100%">
          <stop stopColor="var(--slab-top-light)"/>
          <stop offset=".55" stopColor="var(--slab-top-middle)"/>
          <stop offset="1" stopColor="var(--slab-top-dark)"/>
        </linearGradient>
        <linearGradient id={id + "-side"} x1="0%" y1="20%" x2="100%" y2="80%">
          <stop stopColor="var(--slab-side-dark)"/>
          <stop offset=".48" stopColor="var(--slab-side-light)"/>
          <stop offset="1" stopColor="var(--slab-side-dark)"/>
        </linearGradient>
        <linearGradient id={id + "-rim"} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop stopColor="var(--slab-rim-light)" stopOpacity=".7"/>
          <stop offset=".65" stopColor="var(--slab-rim-light)"/>
          <stop offset="1" stopColor="var(--slab-side-dark)" stopOpacity=".8"/>
        </linearGradient>
      </defs>
      <path d={side} fill={`url(#${id}-side)`} stroke="var(--slab-side-dark)" strokeWidth=".55"/>
      <path d={top} fill={`url(#${id}-top)`} stroke={`url(#${id}-rim)`} strokeWidth="1.2"/>
      <path className="nx-mobile-slab-edge" d="M5 57 Q5 64 17 71 L68 101 Q80 108 92 101 L143 71 Q155 64 155 57" fill="none" stroke="var(--slab-rim-light)" strokeWidth="1.5"/>
    </svg>
  );
}

function OperationsDiagram() {
  const id = useId();
  return (
    <section id="modulos" className="nx-mobile-diagram" aria-label="Módulos conectados de Nexora" tabIndex={-1}>
      <svg viewBox="0 0 600 400" className="nx-mobile-links" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id + "-line"} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop stopColor="var(--mobile-connection)" stopOpacity=".45"/>
            <stop offset=".5" stopColor="var(--mobile-connection)"/>
            <stop offset="1" stopColor="var(--mobile-connection)" stopOpacity=".5"/>
          </linearGradient>
        </defs>
        {nodes.map((node, i) => <g key={node.name}>
          <path d={node.path} className="nx-mobile-link-track" stroke={`url(#${id}-line)`} pathLength={100}/>
          <path d={node.path} className="nx-mobile-link-pulse" pathLength={100} style={{ animationDelay: `${i * -.63}s` }}/>
        </g>)}
      </svg>
      <div className="nx-mobile-core" role="img" aria-label="Operaciones">
        <OperationTile core/>
        <Workflow className="nx-mobile-core-icon" aria-hidden="true" strokeWidth={1.6}/>
        
      </div>
      {nodes.map(({name,icon: Icon,x,y}) => <div key={name} className="nx-mobile-node" style={{left: x + "%", top: y + "%"}} role="img" aria-label={name}>
        <OperationTile/>
        <Icon className="nx-mobile-node-icon" aria-hidden="true" strokeWidth={1.8}/>
        
      </div>)}
    </section>
  );
}


/** Portada móvil pública; no realiza consultas operativas. */
export default function MobileLanding() {
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const waveId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const [active, setActive] = useState<Section>("inicio");
  const goTo = (event: MouseEvent<HTMLAnchorElement>, section: Section) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const root = rootRef.current;
    const target = section === "inicio" ? root : root?.querySelector<HTMLElement>("#" + section);
    if (!root || !target) return;
    event.preventDefault();
    setMenuOpen(false);
    setActive(section);
    const header = root.querySelector<HTMLElement>(".nx-mobile-nav");
    const top = section === "inicio" ? 0 : Math.max(0, target.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - (header?.offsetHeight ?? 60) - 18);
    root.scrollTo({ top, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (section === "inicio") menuRef.current?.focus({ preventScroll: true });
    else target.focus({ preventScroll: true });
  };
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && menuOpen) {
      event.stopPropagation();
      setMenuOpen(false);
      menuRef.current?.focus();
    }
  };
  return (
    <div ref={rootRef} className="nx-mobile-home" id="inicio">
      <div className="nx-mobile-background" aria-hidden="true">
        <svg viewBox="0 0 420 920" preserveAspectRatio="none" focusable="false">
          <defs>
            <linearGradient id={waveId + "-soft"} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop stopColor="var(--mobile-wave)" stopOpacity=".2"/><stop offset=".6" stopColor="var(--mobile-wave)" stopOpacity=".85"/><stop offset="1" stopColor="var(--mobile-wave)" stopOpacity=".35"/>
            </linearGradient>
            <linearGradient id={waveId + "-strong"} x1="0%" y1="0%" x2="85%" y2="100%">
              <stop stopColor="var(--mobile-wave-deep)" stopOpacity=".86"/><stop offset=".5" stopColor="var(--mobile-wave-strong)" stopOpacity=".72"/><stop offset="1" stopColor="var(--mobile-wave-light)" stopOpacity=".35"/>
            </linearGradient>
          </defs>
          <path d="M0 0H225C108 31 30 102 0 192Z" fill={`url(#${waveId}-soft)`}/>
          <path d="M0 0H172C76 28 20 86 0 144Z" fill={`url(#${waveId}-strong)`}/>
          <path d="M420 300C371 461 266 536 58 612C193 626 342 540 420 419Z" fill={`url(#${waveId}-soft)`}/>
          <path d="M420 417C334 568 228 602 74 632C246 642 365 576 420 479Z" fill={`url(#${waveId}-strong)`} opacity=".65"/>
          <path d="M0 880C161 916 316 867 420 817V920H0Z" fill={`url(#${waveId}-soft)`}/>
          <path d="M72 920C230 897 341 902 420 846V920Z" fill={`url(#${waveId}-strong)`}/>
        </svg>
      </div>
      <header className="nx-mobile-nav" onKeyDown={closeOnEscape}>
        <a className="nx-mobile-brand" href="#inicio" aria-label="Nexora, Inicio" onClick={event => goTo(event,"inicio")}>
          <BrandLogo variant="horizontal" className="nx-mobile-brand-art"/>
        </a>
        <div className="nx-mobile-nav-controls">
          <ThemeToggle/>
          <button ref={menuRef} type="button" className="nx-mobile-menu-toggle" aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"} aria-expanded={menuOpen} aria-controls={menuId} onClick={() => setMenuOpen(open => !open)}>
            {menuOpen ? <X aria-hidden="true"/> : <Menu aria-hidden="true"/>}
          </button>
        </div>
        <nav id={menuId} className="nx-mobile-menu" aria-label="Navegación de Inicio" hidden={!menuOpen}>
          {navigation.map(({section,label,icon:Icon}) => <a key={section} href={"#" + section} aria-current={active===section ? "location" : undefined} onClick={event => goTo(event,section)}><Icon aria-hidden="true"/>{label}</a>)}
        </nav>
      </header>
      <main className="nx-mobile-main" id="contenido">
        <section className="nx-mobile-copy" aria-labelledby="titulo-nexora">
          <span className="nx-mobile-rule" aria-hidden="true"/>
          <h1 id="titulo-nexora">Gestión operativa <span>en un solo lugar.</span></h1>
          <p>Organiza tu operación de forma simple, segura y eficiente.</p>
          <Link to="/login" className="nx-mobile-cta">Iniciar sesión <ArrowRight aria-hidden="true"/></Link>
          <p className="nx-mobile-access-note"><ShieldCheck aria-hidden="true"/>Acceso exclusivo para personal autorizado.</p>
        </section>
        <OperationsDiagram/>
        <section id="caracteristicas" className="nx-mobile-features" aria-label="Características" tabIndex={-1}>
          {features.map(({icon:Icon,title,description}) => <article key={title}>
            <span className="nx-mobile-feature-icon"><Icon aria-hidden="true" strokeWidth={1.8}/></span>
            <div><h2>{title}</h2><p>{description}</p></div>
          </article>)}
        </section>
      </main>
    </div>
  );
}
