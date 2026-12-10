import { cn } from "@/lib/utils";

/** Identidad vectorial oficial con acabado facetado, exclusivo de la portada y acceso. */
export const AccessBrand = ({ variant = "symbol", className }: {
  variant?: "symbol" | "stacked"; className?: string;
}) => (
  <span className={cn("nx-access-artwork inline-block shrink-0", className)}>
    <img src={`/branding/nexora-access-${variant}-light.svg`} alt="Nexora" draggable={false}
      className="block h-full w-full object-contain dark:hidden" />
    <img src={`/branding/nexora-access-${variant}-dark.svg`} alt="Nexora" draggable={false}
      className="hidden h-full w-full object-contain dark:block" />
  </span>
);
