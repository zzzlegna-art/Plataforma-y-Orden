import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Archive,
  Boxes,
  BookOpen,
  ClipboardList,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  PackageCheck,
  PackagePlus,
  ScanLine,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Users,
  Wifi,
  Zap,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** Guía breve, agrupada por el trabajo que el usuario quiere realizar. */
const GRUPOS = [
  {
    key: "operacion",
    items: [
      { key: "panel", icon: LayoutDashboard },
      { key: "catalogo", icon: FileSpreadsheet },
      { key: "recepcion", icon: PackagePlus },
      { key: "inventario", icon: Boxes },
      { key: "seriales", icon: ScanLine },
    ],
  },
  {
    key: "seguimiento",
    items: [
      { key: "pedidos", icon: ClipboardList },
      { key: "pedidoRapido", icon: Zap },
      { key: "pedidoExcel", icon: FileSpreadsheet },
      { key: "clientes", icon: Users },
      { key: "garantias", icon: ShieldCheck },
      { key: "historial", icon: History },
    ],
  },
  {
    key: "gestion",
    items: [
      { key: "ventasPrevias", icon: Archive },
      { key: "catalogos", icon: Boxes },
      { key: "liberar", icon: PackageCheck },
      { key: "admin", icon: Settings },
      { key: "movil", icon: Smartphone },
    ],
  },
] as const;

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
type GroupKey = "all" | typeof GRUPOS[number]["key"];

/**
 * Guía de uso disponible tanto desde la pantalla de acceso como desde la navegación.
 * Incluye búsqueda para encontrar rápidamente un módulo o una tarea.
 */
export const PlatformGuide = ({ variant = "hero" }: { variant?: "hero" | "sidebar" }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const [group, setGroup] = useState<GroupKey>("all");
  const gruposFiltrados = useMemo(() => {
    const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
    return GRUPOS.filter(item => group === "all" || item.key === group).map(grupo => ({
      ...grupo,
      items: grupo.items.filter(item => {
        const haystack = normalize([t(`guide.${item.key}.title`), t(`guide.${item.key}.text`), t(`guide.groups.${grupo.key}`)].join(" "));
        return terms.every(term => haystack.includes(term));
      }),
    })).filter(grupo => grupo.items.length > 0);
  }, [query, group, t]);
  const resultados = gruposFiltrados.reduce((total, grupo) => total + grupo.items.length, 0);
  const cambiarApertura = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) { setQuery(""); setGroup("all"); }
  };

  return (
    <>
      <Button
        type="button"
        variant={variant === "sidebar" ? "sidebar" : "outline"}
        onClick={() => cambiarApertura(true)}
        className={cn("w-full justify-start transition-colors active:scale-100",
          variant === "hero" && "justify-center border-border bg-transparent hover:bg-muted")}
      >
        <BookOpen className="shrink-0 text-primary" />
        <span className="truncate font-medium">{t("guide.open")}</span>
      </Button>

      <Dialog open={open} onOpenChange={cambiarApertura}>
        <DialogContent className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[760px] max-sm:max-h-[92dvh] max-sm:pb-0">
          <DialogHeader className="shrink-0 border-b border-border px-5 pb-4 pt-5 text-left sm:px-7 sm:pt-6">
            <div className="flex items-center gap-3 pr-10">
              <BookOpen aria-hidden="true" className="h-6 w-6 shrink-0 text-primary" />
              <div className="min-w-0">
                <DialogTitle className="text-xl font-semibold tracking-tight">{t("guide.title")}</DialogTitle>
                <DialogDescription className="mt-1 text-xs leading-relaxed sm:text-sm">{t("guide.subtitle")}</DialogDescription>
              </div>
            </div>
            <div className="relative mt-4">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" value={query} onChange={event => {setQuery(event.target.value);setGroup("all");}}
                onKeyDown={event => { if(event.key === "Enter") event.preventDefault(); }}
                aria-label={t("guide.searchLabel")} placeholder={t("guide.searchPlaceholder")}
                className="h-11 rounded-xl bg-background pl-9 pr-10 text-base sm:text-sm [&::-webkit-search-cancel-button]:hidden" />
              {query && <Button type="button" variant="ghost" size="icon" aria-label={t("guide.clearSearch")} className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2" onClick={() => setQuery("")}><X aria-hidden="true" className="h-4 w-4" /></Button>}
            </div>
            <nav aria-label={t("guide.filterLabel")} className="mt-2 flex flex-wrap gap-1.5">
              {(["all", ...GRUPOS.map(item=>item.key)] as GroupKey[]).map(key => (
                <button key={key} type="button" aria-pressed={group === key}
                  onClick={()=>setGroup(key)}
                  className={cn("rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    group === key ? "bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                  {key === "all" ? t("guide.all") : t(`guide.groups.${key}`)}
                </button>
              ))}
            </nav>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-7">
            {gruposFiltrados.length ? (
              <div className="space-y-5">
                {gruposFiltrados.map(grupo=>(
                  <section key={grupo.key} aria-labelledby={`guide-group-${grupo.key}`}>
                    <h3 id={`guide-group-${grupo.key}`} className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground">{t(`guide.groups.${grupo.key}`)}</h3>
                    <ul className="grid grid-cols-1 divide-y divide-border/65 sm:grid-cols-2 sm:divide-y-0 sm:gap-x-7">
                      {grupo.items.map(item=>(
                        <li key={item.key} className="flex min-w-0 items-start gap-3 py-3 sm:border-b sm:border-border/65">
                          <item.icon aria-hidden="true" className="mt-0.5 h-[19px] w-[19px] shrink-0 text-primary" />
                          <div className="min-w-0">
                            <h4 className="text-sm font-semibold leading-5">{t(`guide.${item.key}.title`)}</h4>
                            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t(`guide.${item.key}.text`)}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            ) : (
              <div className="px-4 py-12 text-center">
                <Search aria-hidden="true" className="mx-auto mb-3 h-6 w-6 text-muted-foreground" />
                <p className="text-sm font-semibold">{t("guide.noResults")}</p>
                <p className="mt-1 text-xs text-muted-foreground">{t("guide.noResultsHint")}</p>
                <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={()=>{setQuery("");setGroup("all");}}>{t("guide.clearSearch")}</Button>
              </div>
            )}
          </div>

          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-7">
            <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
              <Wifi aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span aria-live="polite">{t("guide.count", { count: resultados })} · {t("guide.sync.text")}</span>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={()=>cambiarApertura(false)}>{t("guide.close")}</Button>
          </footer>
        </DialogContent>
      </Dialog>
    </>
  );
};
