import type { AdPlatform } from "@/db/schema";
import type { AdsProvider } from "./types";
import { makeSampleProvider } from "./sample";
import { metaAdsProvider } from "./meta";
import { googleAdsProvider } from "./google";

export * from "./types";

/**
 * Seleciona o provider de métricas por plataforma.
 *
 * Padrão: APIs oficiais (Meta Marketing API / Google Ads API).
 * ADS_MODE=sample → dados de EXEMPLO (só para demonstração/dev local).
 */
export function resolveProvider(platform: AdPlatform): AdsProvider {
  if (isSampleMode()) return makeSampleProvider(platform);
  switch (platform) {
    case "meta_ads":
      return metaAdsProvider;
    case "google_ads":
      return googleAdsProvider;
    default:
      throw new Error(`Plataforma não suportada: ${platform}`);
  }
}

export function isSampleMode(): boolean {
  return process.env.ADS_MODE === "sample";
}

export function isLiveMode(): boolean {
  return !isSampleMode();
}
