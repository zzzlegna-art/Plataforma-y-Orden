import { cn } from "@/lib/utils";

type BrandLogoVariant = "horizontal" | "symbol" | "stacked";

const sources: Record<BrandLogoVariant, { light: string; dark: string; width: number; height: number }> = {
  horizontal: {
    light: "/branding/nexora-horizontal-light.png?v=emerald-20261209",
    dark: "/branding/nexora-horizontal-dark.png?v=emerald-20261209",
    width: 556,
    height: 128,
  },
  symbol: {
    light: "/branding/nexora-symbol.png?v=emerald-20261209",
    dark: "/branding/nexora-symbol-dark.png?v=emerald-20261209",
    width: 384,
    height: 400,
  },
  stacked: {
    light: "/branding/nexora-logo-light.png?v=emerald-20261209",
    dark: "/branding/nexora-logo-dark.png?v=emerald-20261209",
    width: 448,
    height: 448,
  },
};

/**
 * Identidad oficial Nexora en PNG, con variante legible para cada tema.
 * No usa CSS filters sobre el logotipo: las dos versiones se producen
 * desde el mismo archivo maestro esmeralda, conservando el símbolo y el wordmark.
 */
export const BrandLogo = ({
  variant = "symbol",
  className,
  alt = "Nexora",
}: {
  variant?: BrandLogoVariant;
  className?: string;
  alt?: string;
}) => {
  const asset = sources[variant];
  return (
    <span className={cn("inline-block shrink-0", className)}>
      <img
        src={asset.light}
        width={asset.width}
        height={asset.height}
        alt={alt}
        draggable={false}
        className="block h-full w-full object-contain dark:hidden"
      />
      <img
        src={asset.dark}
        width={asset.width}
        height={asset.height}
        alt={alt}
        draggable={false}
        className="hidden h-full w-full object-contain dark:block"
      />
    </span>
  );
};
