import type { AdPlatform } from "@/db/schema";
import type { AdsProvider } from "./types";
import { makeSampleProvider } from "./sample";
import { metaAdsProvider } from "./meta";
import { googleAdsProvider } from "./google";

export * from "./types";

/**
 * Seleciona o provider de métricas por plataforma.
 *
 * ADS_MODE=live  → usa a API real (Meta/Google). Requer credenciais.
 * ADS_MODE!=live → usa o provider de EXEMPLO (dashboards funcionam sem chaves).
 *
 * Assim, ligar os dados reais é só configurar o ambiente + cadastrar as
 * credenciais dos clientes — sem mudança de código.
 */
export function resolveProvider(platform: AdPlatform): AdsProvider {
  const live = process.env.ADS_MODE === "live";
  if (!live) return makeSampleProvider(platform);
  switch (platform) {
    case "meta_ads":
      return metaAdsProvider;
    case "google_ads":
      return googleAdsProvider;
    default:
      return makeSampleProvider(platform);
  }
}

export function isLiveMode(): boolean {
  return process.env.ADS_MODE === "live";
}
