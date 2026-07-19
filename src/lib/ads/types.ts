import type { AdPlatform } from "@/db/schema";

// Contrato comum das integrações de anúncios (somente leitura — §8 do PRD).

export const PERIODS = ["last_7d", "last_30d"] as const;
export type Period = (typeof PERIODS)[number];

export const PERIOD_LABEL: Record<Period, string> = {
  last_7d: "Últimos 7 dias",
  last_30d: "Últimos 30 dias",
};

export interface CampaignMetrics {
  campaignId: string;
  campaignName: string;
  spend: number; // investimento
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number; // receita atribuída (para ROAS)
}

export interface MetricsPayload {
  currency: string;
  totals: {
    spend: number;
    impressions: number;
    clicks: number;
    conversions: number;
    revenue: number;
  };
  campaigns: CampaignMetrics[];
}

export interface FetchParams {
  externalAccountId: string;
  credential: string | null; // token decifrado (ou null em modo sample)
  period: Period;
}

export interface AdsProvider {
  platform: AdPlatform;
  fetchMetrics(params: FetchParams): Promise<MetricsPayload>;
}

// ---- KPIs derivados (calculados na leitura, não armazenados) ----

export interface Kpis {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  ctr: number; // cliques / impressões
  cpc: number; // custo por clique
  cpa: number; // custo por conversão (CPL/CPA)
  roas: number; // receita / investimento
  convRate: number; // conversões / cliques
}

export function computeKpis(t: MetricsPayload["totals"]): Kpis {
  return {
    spend: t.spend,
    impressions: t.impressions,
    clicks: t.clicks,
    conversions: t.conversions,
    revenue: t.revenue,
    ctr: t.impressions > 0 ? t.clicks / t.impressions : 0,
    cpc: t.clicks > 0 ? t.spend / t.clicks : 0,
    cpa: t.conversions > 0 ? t.spend / t.conversions : 0,
    roas: t.spend > 0 ? t.revenue / t.spend : 0,
    convRate: t.clicks > 0 ? t.conversions / t.clicks : 0,
  };
}

export function emptyPayload(currency = "BRL"): MetricsPayload {
  return {
    currency,
    totals: { spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 },
    campaigns: [],
  };
}

export function sumCampaigns(
  campaigns: CampaignMetrics[],
  currency = "BRL",
): MetricsPayload {
  const totals = campaigns.reduce(
    (acc, c) => ({
      spend: acc.spend + c.spend,
      impressions: acc.impressions + c.impressions,
      clicks: acc.clicks + c.clicks,
      conversions: acc.conversions + c.conversions,
      revenue: acc.revenue + c.revenue,
    }),
    { spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 },
  );
  return { currency, totals, campaigns };
}
