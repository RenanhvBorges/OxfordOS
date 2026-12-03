import Image from "next/image";

// Marcas oficiais (SVG, cores originais) em miniatura. Pertencem às
// respectivas empresas; usadas só para identificar a plataforma.
const LOGOS = {
  meta_ads: { src: "/brand/platforms/meta-ads.svg", label: "Meta Ads", ratio: 256 / 171 },
  google_ads: { src: "/brand/platforms/google-ads.svg", label: "Google Ads", ratio: 256 / 230 },
  shopify: { src: "/brand/platforms/shopify.svg", label: "Shopify", ratio: 256 / 292 },
} as const;

export function PlatformLogo({
  platform,
  size = 16,
  className,
}: {
  platform: string;
  /** Altura em px. */
  size?: number;
  className?: string;
}) {
  const logo = LOGOS[platform as keyof typeof LOGOS];
  if (!logo) return null;
  return (
    <Image
      src={logo.src}
      alt={logo.label}
      title={logo.label}
      width={Math.round(size * logo.ratio)}
      height={size}
      unoptimized
      className={className}
      style={{ height: size, width: "auto" }}
    />
  );
}
