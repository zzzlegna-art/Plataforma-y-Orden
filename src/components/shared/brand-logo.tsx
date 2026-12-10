import { cn } from "@/lib/utils";

type BrandLogoVariant = "horizontal" | "symbol" | "stacked";

const sources: Record<BrandLogoVariant, { light: string; dark: string; width: number; height: number }> = {
  horizontal: {
    light: "/branding/nexora-horizontal-light.png?v=emerald-hd-20261210",
    dark: "/branding/nexora-horizontal-dark.png?v=emerald-hd-20261210",
    width: 556,
    height: 128,
  },
  symbol: {
    light: "/branding/nexora-symbol.png?v=emerald-hd-20261210",
    dark: "/branding/nexora-symbol-dark.png?v=emerald-hd-20261210",
    width: 384,
    height: 400,
  },
  stacked: {
    light: "/branding/nexora-logo-light.png?v=emerald-hd-20261210",
    dark: "/branding/nexora-logo-dark.png?v=emerald-hd-20261210",
    width: 448,
    height: 448,
  },
};

/**
 * Identidad oficial Nexora en SVG con respaldo PNG, con variante legible para cada tema.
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
      <picture className="block h-full w-full dark:hidden">
        <source type="image/svg+xml" srcSet={asset.light.replace(".png?", ".svg?")} />
      <img
        src={asset.light}
        width={asset.width}
        height={asset.height}
        alt={alt}
        draggable={false}
        className="block h-full w-full object-contain"
      />
      </picture>
      <picture className="hidden h-full w-full dark:block">
        <source type="image/svg+xml" srcSet={asset.dark.replace(".png?", ".svg?")} />
      <img
        src={asset.dark}
        width={asset.width}
        height={asset.height}
        alt={alt}
        draggable={false}
        className="block h-full w-full object-contain"
      />
      </picture>
    </span>
  );
};
