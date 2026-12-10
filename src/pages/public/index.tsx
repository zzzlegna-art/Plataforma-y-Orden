import { ArrowRight, Boxes, ClipboardList, House, Layers, LayoutGrid, Package, ScanBarcode, ShieldCheck, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { BrandLogo } from "@/components/shared/brand-logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import "./home-emerald.css";

const MODULES = [
  { icon: Package, title: "Recepción" },
  { icon: Boxes, title: "Inventario" },
  { icon: ScanBarcode, title: "Seriales" },
  { icon: ClipboardList, title: "Pedidos" },
  { icon: Users, title: "Clientes" },
  { icon: ShieldCheck, title: "Garantías" },
];

/** Portada pública sin consultas ni registros operativos. */
const PublicLanding = () => (
  <div className="nx-public-emerald" id="inicio">
    <svg className="nx-public-waves" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="nx-home-wave" x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--home-wave-deep)"/><stop offset=".65" stopColor="var(--home-wave-mid)"/><stop offset="1" stopColor="var(--home-wave-light)"/></linearGradient>
        <linearGradient id="nx-home-rim" x1="0" y1="1" x2="1" y2="0"><stop stopColor="var(--home-wave-light)" stopOpacity=".12"/><stop offset=".48" stopColor="var(--home-glint)"/><stop offset="1" stopColor="var(--home-wave-light)" stopOpacity=".1"/></linearGradient>
      </defs>
      <path d="M0 0H650C455 75 170 112 0 306Z" fill="url(#nx-home-wave)" opacity=".48"/>
      <path d="M0 0H530C350 100 135 93 0 240Z" fill="url(#nx-home-wave)"/>
      <path d="M0 240C135 93 350 100 530 0" fill="none" stroke="url(#nx-home-rim)" strokeWidth="2"/>
      <path d="M635 900C1020 784 1255 695 1600 420V900Z" fill="url(#nx-home-wave)" opacity=".14"/>
      <path d="M790 900C1110 840 1440 810 1600 690V900Z" fill="url(#nx-home-wave)" opacity=".8"/>
      <path d="M790 900C1110 840 1440 810 1600 690" fill="none" stroke="url(#nx-home-rim)" strokeWidth="2"/>
    </svg>
    <header className="nx-public-nav">
      <nav aria-label="Navegación de Inicio">
        <a href="#inicio" className="nx-public-nav-active"><House aria-hidden="true"/>Inicio</a>
        <a href="#caracteristicas"><Layers aria-hidden="true"/>Características</a>
        <a href="#modulos"><LayoutGrid aria-hidden="true"/>Módulos</a>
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
          <BrandLogo variant="symbol" className="nx-public-symbol" alt="Nexora"/>
        </div>
      </section>
      <section id="modulos" className="nx-public-modules" aria-label="Módulos de Nexora">
        {MODULES.map(({icon: Icon,title}) => <article key={title}><Icon aria-hidden="true"/><h2>{title}</h2></article>)}
      </section>
      <footer className="nx-public-security"><span aria-hidden="true"/><ShieldCheck aria-hidden="true"/><p>Acceso exclusivo para personal autorizado.</p><span aria-hidden="true"/></footer>
      <section id="caracteristicas" className="nx-public-details" aria-label="Características">
        <h2>Características</h2>
        <div><p><strong>Trazabilidad</strong><span>Consulta el historial de cada equipo.</span></p><p><strong>Acceso por roles</strong><span>Funciones según el perfil autorizado.</span></p><p><strong>Exportaciones</strong><span>Reportes PDF y hojas de cálculo.</span></p></div>
      </section>
    </main>
  </div>
);

export default PublicLanding;
