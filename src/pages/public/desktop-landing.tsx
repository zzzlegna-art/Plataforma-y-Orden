import { useId, useRef, useState, type MouseEvent } from "react";
import { ArrowRight, Boxes, ChartNoAxesColumnIncreasing, ClipboardList, House, Layers, LayoutGrid, Package, ScanBarcode, ShieldCheck, Users, Workflow, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { BrandLogo } from "@/components/shared/brand-logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import "./home-desktop.css";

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

/** Rounded isometric slab with separately drawn top and extruded side faces. */
function OperationTile({core = false}: {core?: boolean}) {
  const id = useId();
  const top = "M68 13 Q80 6 92 13 L143 43 Q155 50 155 57 Q155 64 143 71 L92 101 Q80 108 68 101 L17 71 Q5 64 5 57 Q5 50 17 43 Z";
  const side = "M5 57 Q5 64 17 71 L68 101 Q80 108 92 101 L143 71 Q155 64 155 57 L155 72 Q155 79 143 86 L92 116 Q80 123 68 116 L17 86 Q5 79 5 72 Z";
  return (
    <svg className={"nx-desk-slab" + (core ? " nx-desk-slab-core" : "")} viewBox="0 0 160 130" aria-hidden="true" focusable="false">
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
      <path className="nx-desk-slab-edge" d="M5 57 Q5 64 17 71 L68 101 Q80 108 92 101 L143 71 Q155 64 155 57" fill="none" stroke="var(--slab-rim-light)" strokeWidth="1.5"/>
    </svg>
  );
}

function OperationsDiagram() {
  const id = useId();
  return (
    <section id="modulos" className="nx-desk-diagram" aria-label="Módulos conectados de Nexora" tabIndex={-1}>
      <svg viewBox="0 0 600 400" className="nx-desk-links" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id + "-line"} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop stopColor="var(--desk-connection)" stopOpacity=".45"/>
            <stop offset=".5" stopColor="var(--desk-connection)"/>
            <stop offset="1" stopColor="var(--desk-connection)" stopOpacity=".5"/>
          </linearGradient>
        </defs>
        {nodes.map((node, i) => <g key={node.name}>
          <path d={node.path} className="nx-desk-link-track" stroke={`url(#${id}-line)`} pathLength={100}/>
          <path d={node.path} className="nx-desk-link-pulse" pathLength={100} style={{ animationDelay: `${i * -.63}s` }}/>
        </g>)}
      </svg>
      <div className="nx-desk-core" role="img" aria-label="Operaciones" tabIndex={0}>
        <OperationTile core/>
        <Workflow className="nx-desk-core-icon" aria-hidden="true" strokeWidth={1.6}/>
        <span className="nx-desk-core-name" aria-hidden="true">Operaciones</span>
      </div>
      {nodes.map(({name,icon: Icon,x,y}) => <div key={name} className="nx-desk-node" style={{left: x + "%", top: y + "%"}} role="img" aria-label={name} tabIndex={0}>
        <OperationTile/>
        <Icon className="nx-desk-node-icon" aria-hidden="true" strokeWidth={1.8}/>
        <span className="nx-desk-node-name" aria-hidden="true">{name}</span>
      </div>)}
    </section>
  );
}

/** Public illustration only: no operational queries or private database schema. */
export default function DesktopLanding() {
  const rootRef = useRef<HTMLDivElement>(null);
  const waveId = useId();
  const [active, setActive] = useState<Section>("inicio");
  const goTo = (event: MouseEvent<HTMLAnchorElement>, section: Section) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const root = rootRef.current;
    const target = section === "inicio" ? root : root?.querySelector<HTMLElement>("#" + section);
    if (!root || !target) return;
    event.preventDefault();
    setActive(section);
    const top = section === "inicio" ? 0 : Math.max(0, target.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 100);
    root.scrollTo({top, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
    if (section !== "inicio") target.focus({preventScroll:true});
  };
  return (
    <div ref={rootRef} className="nx-desktop-home" id="inicio">
      <div className="nx-desk-background" aria-hidden="true">
        <svg viewBox="0 0 1440 900" preserveAspectRatio="none" focusable="false">
          <defs>
            <linearGradient id={waveId + "-soft"} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop stopColor="var(--desk-wave)" stopOpacity=".2"/>
              <stop offset=".6" stopColor="var(--desk-wave)" stopOpacity=".8"/>
              <stop offset="1" stopColor="var(--desk-wave)" stopOpacity=".35"/>
            </linearGradient>
            <linearGradient id={waveId + "-strong"} x1="0%" y1="0%" x2="85%" y2="100%">
              <stop stopColor="var(--desk-wave-deep)" stopOpacity=".9"/>
              <stop offset=".48" stopColor="var(--desk-wave-strong)" stopOpacity=".72"/>
              <stop offset="1" stopColor="var(--desk-wave-light)" stopOpacity=".25"/>
            </linearGradient>
          </defs>
          <path d="M0 0H510C292 24 142 53 0 215Z" fill={`url(#${waveId}-soft)`}/>
          <path d="M0 0H350C169 29 80 63 0 145Z" fill={`url(#${waveId}-strong)`}/>
          <path d="M1440 130C1330 354 1160 471 875 530C792 547 730 550 695 550C905 578 1260 550 1440 355Z" fill={`url(#${waveId}-soft)`}/>
          <path className="nx-desk-wave-right" d="M1440 350C1300 536 1140 568 1010 578C956 582 907 585 865 586C1120 616 1340 575 1440 470Z" fill={`url(#${waveId}-strong)`}/>
          <path d="M0 827C350 937 1010 902 1440 704V900H0Z" fill={`url(#${waveId}-soft)`}/>
          <path d="M795 900C1110 872 1345 815 1440 745V900Z" fill={`url(#${waveId}-strong)`}/>
          <path className="nx-desk-wave-right-rim" d="M1440 350C1300 536 1140 568 1010 578C956 582 907 585 865 586" vectorEffect="non-scaling-stroke"/>
          <path className="nx-desk-wave-rim" d="M0 145C80 63 169 29 350 0 M795 900C1110 872 1345 815 1440 745" fill="none" vectorEffect="non-scaling-stroke"/>
        </svg>
      </div>
      <header className="nx-desk-nav">
        <a className="nx-desk-brand" href="#inicio" aria-label="Nexora, Inicio" onClick={event => goTo(event,"inicio")}><BrandLogo variant="horizontal" className="nx-desk-brand-art"/></a>
        <nav aria-label="Navegación de Inicio">
          {([{section:"inicio", label:"Inicio", icon:House},{section:"caracteristicas",label:"Características",icon:Layers},{section:"modulos",label:"Módulos",icon:LayoutGrid}] as const).map(({section,label,icon:Icon}) =>
            <a key={section} href={"#" + section} aria-current={active===section?"location":undefined} onClick={event => goTo(event,section)}><Icon aria-hidden="true"/>{label}</a>)}
        </nav>
        <div className="nx-desk-theme"><ThemeToggle/></div>
      </header>
      <main className="nx-desk-main" id="contenido">
        <div className="nx-desk-hero">
          <section className="nx-desk-copy" aria-labelledby="titulo-nexora">
            <span className="nx-desk-rule" aria-hidden="true"/>
            <h1 id="titulo-nexora">Gestión operativa <span>en un solo lugar.</span></h1>
            <p>Organiza tu operación de forma simple, segura y eficiente.</p>
            <Link to="/login" className="nx-desk-cta">Iniciar sesión <ArrowRight aria-hidden="true"/></Link>
            <p className="nx-desk-access-note"><ShieldCheck aria-hidden="true"/>Acceso exclusivo para personal autorizado.</p>
          </section>
          <OperationsDiagram/>
        </div>
        <section id="caracteristicas" className="nx-desk-features" aria-label="Características" tabIndex={-1}>
          {features.map(({icon:Icon,title,description}) => <article key={title}>
            <span className="nx-desk-feature-icon"><Icon aria-hidden="true" strokeWidth={1.8}/></span>
            <div><h2>{title}</h2><p>{description}</p></div>
          </article>)}
        </section>
      </main>
    </div>
  );
}
