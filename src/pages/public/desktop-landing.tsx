import { useId, useRef, useState, type MouseEvent } from "react";
import { ArrowRight, Boxes, ChartNoAxesColumnIncreasing, ClipboardList, House, Layers, LayoutGrid, Package, ScanBarcode, ShieldCheck, Users, Workflow, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { BrandLogo } from "@/components/shared/brand-logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import "./home-desktop.css";

const nodes = [
  { name: "Recepción", icon: Package, x: 27, y: 20, path: "M 300 200 C 260 200 260 80 162 80" },
  { name: "Inventario", icon: Boxes, x: 67, y: 15, path: "M 300 200 C 340 200 340 60 402 60" },
  { name: "Seriales", icon: ScanBarcode, x: 86, y: 43, path: "M 300 200 C 390 200 430 172 516 172" },
  { name: "Pedidos", icon: ClipboardList, x: 29, y: 82, path: "M 300 200 C 255 200 250 328 174 328" },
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
      <div className="nx-desk-core" aria-label="Operaciones">
        <span className="nx-desk-tile nx-desk-core-tile" aria-hidden="true"/>
        <Workflow className="nx-desk-core-icon" aria-hidden="true" strokeWidth={1.6}/>
        <span className="nx-desk-core-name">Operaciones</span>
      </div>
      {nodes.map(({name,icon: Icon,x,y}) => <div key={name} className="nx-desk-node" style={{left: x + "%", top: y + "%"}} aria-label={name}>
        <span className="nx-desk-tile" aria-hidden="true"/>
        <Icon className="nx-desk-node-icon" aria-hidden="true" strokeWidth={1.8}/>
        <span className="nx-desk-node-name">{name}</span>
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
              <stop stopColor="var(--desk-wave-strong)" stopOpacity=".85"/>
              <stop offset=".55" stopColor="var(--desk-wave-strong)" stopOpacity=".5"/>
              <stop offset="1" stopColor="var(--desk-wave-strong)" stopOpacity=".12"/>
            </linearGradient>
          </defs>
          <path d="M0 0H510C292 24 142 53 0 215Z" fill={`url(#${waveId}-soft)`}/>
          <path d="M0 0H350C169 29 80 63 0 145Z" fill={`url(#${waveId}-strong)`}/>
          <path d="M1440 155C1350 385 1150 500 810 537C1070 540 1320 507 1440 348Z" fill={`url(#${waveId}-soft)`}/>
          <path d="M0 827C350 937 1010 902 1440 704V900H0Z" fill={`url(#${waveId}-soft)`}/>
          <path d="M795 900C1110 872 1345 815 1440 745V900Z" fill={`url(#${waveId}-strong)`}/>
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
