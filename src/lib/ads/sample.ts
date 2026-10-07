import type { AdsProvider, FetchParams, CampaignMetrics } from "./types";
import { sumCampaigns } from "./types";
import { rangeDays, type DailyPoint, type DateRange, type Period } from "./types";
import type { AdPlatform } from "@/db/schema";

/**
 * Provider de dados de EXEMPLO — determinístico a partir do id da conta.
 * Usado apenas com ADS_MODE=sample (demonstração/desenvolvimento local).
 */
function seededRandom(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function hash(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const CAMPAIGN_NAMES: Record<AdPlatform, string[]> = {
  meta_ads: [
    "Captação — Público Frio",
    "Remarketing — Visitantes 30d",
    "Conversão — Lookalike 1%",
  ],
  google_ads: [
    "Search — Marca",
    "Search — Genéricas",
    "Performance Max — Catálogo",
  ],
};

const DAYS_BY_PERIOD: Record<Period, number> = {
  today: 1,
  last_7d: 7,
  last_30d: 30,
  this_month: 15,
  last_month: 30,
};

/** Eventos de conversão de exemplo, coerentes com cliques e conversões. */
function sampleEvents(platform: AdPlatform, clicks: number, conversions: number, revenue: number) {
  const events: Record<string, number> = {
    "std.landing_page_view": Math.round(clicks * 0.72),
    "std.view_content": Math.round(clicks * 0.45),
    "std.add_to_cart": conversions * 3,
    "std.initiate_checkout": conversions * 2,
    "std.purchase": conversions,
  };
  const eventValues: Record<string, number> = { "std.purchase": revenue };
  if (platform === "meta_ads") {
    events["meta.link_click"] = clicks;
    events["meta.omni_purchase"] = conversions;
    eventValues["meta.omni_purchase"] = revenue;
  } else {
    events["gads.1001"] = conversions;
    eventValues["gads.1001"] = revenue;
    events["gads.1002"] = conversions * 3;
  }
  return { events, eventValues, purchases: conversions };
}

const SAMPLE_LABELS: Record<string, string> = {
  "gads.1001": "Compra (tag do Google)",
  "gads.1002": "Adicionar ao carrinho (GA4)",
};

/** Divide os totais em dias, com variação determinística (dados de exemplo). */
function sampleDaily(
  platform: AdPlatform,
  totals: { spend: number; impressions: number; clicks: number; conversions: number; revenue: number },
  period: Period | DateRange,
  rnd: () => number,
): DailyPoint[] {
  const n = typeof period === "string" ? DAYS_BY_PERIOD[period] : rangeDays(period);
  const weights = Array.from({ length: n }, () => 0.5 + rnd());
  const sum = weights.reduce((a, b) => a + b, 0);
  const end = typeof period === "string" ? Date.now() : Date.parse(`${period.until}T12:00:00Z`);
  return weights.map((w, i) => {
    const share = w / sum;
    const date = new Date(end - (n - 1 - i) * 86400000).toISOString().slice(0, 10);
    const clicks = Math.round(totals.clicks * share);
    const conversions = Math.round(totals.conversions * share);
    const revenue = Math.round(totals.revenue * share * 100) / 100;
    return {
      date,
      spend: Math.round(totals.spend * share * 100) / 100,
      impressions: Math.round(totals.impressions * share),
      clicks,
      conversions,
      revenue,
      leads: 0,
      messages: 0,
      ...sampleEvents(platform, clicks, conversions, revenue),
    };
  });
}

export function makeSampleProvider(platform: AdPlatform): AdsProvider {
  return {
    platform,
    async fetchMetrics({ externalAccountId, period }: FetchParams) {
      const factor =
        typeof period === "string"
          ? {
              today: 0.15,
              last_7d: 1,
              last_30d: 4.3,
              this_month: 2,
              last_month: 4.3,
            }[period]
          : rangeDays(period) / 7;
      const periodKey = typeof period === "string" ? period : `${period.since}_${period.until}`;
      const rnd = seededRandom(hash(externalAccountId + platform + periodKey));
      const names = CAMPAIGN_NAMES[platform];

      const campaigns: CampaignMetrics[] = names.map((name, i) => {
        const impressions = Math.round((8000 + rnd() * 40000) * factor);
        const ctr = 0.008 + rnd() * 0.03;
        const clicks = Math.round(impressions * ctr);
        const cpc = 0.6 + rnd() * 2.4;
        const spend = Math.round(clicks * cpc * 100) / 100;
        const convRate = 0.03 + rnd() * 0.08;
        const conversions = Math.round(clicks * convRate);
        const ticket = 80 + rnd() * 220;
        const revenue = Math.round(conversions * ticket * 100) / 100;
        return {
          campaignId: `${platform}-${i + 1}`,
          campaignName: name,
          spend,
          impressions,
          clicks,
          conversions,
          revenue,
          ...sampleEvents(platform, clicks, conversions, revenue),
        };
      });

      const result = sumCampaigns(campaigns, "BRL");
      return {
        ...result,
        daily: sampleDaily(platform, result.totals, period, rnd),
        eventLabels: platform === "google_ads" ? SAMPLE_LABELS : undefined,
        source: "sample" as const,
      };
    },
  };
}
