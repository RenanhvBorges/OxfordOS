import type { AdPlatform } from "@/db/schema";

// Contrato comum das integrações de anúncios (somente leitura — §8 do PRD).

// Períodos coletados a cada sync. Os nomes seguem os date_presets da Meta;
// o provider do Google traduz para os equivalentes do GAQL.
export const PERIODS = [
  "today",
  "last_7d",
  "last_30d",
  "this_month",
  "last_month",
] as const;
export type Period = (typeof PERIODS)[number];

export const PERIOD_LABEL: Record<Period, string> = {
  today: "Hoje",
  last_7d: "Últimos 7 dias",
  last_30d: "Últimos 30 dias",
  this_month: "Este mês",
  last_month: "Mês passado",
};

export interface CampaignMetrics {
  campaignId: string;
  campaignName: string;
  spend: number; // investimento
  impressions: number;
  clicks: number;
  conversions: number; // resultado total (leads + compras + conversas)
  revenue: number; // receita atribuída (para ROAS)
  // Detalhe do resultado (Meta). Opcionais: snapshots antigos não têm.
  leads?: number;
  purchases?: number;
  messages?: number; // conversas iniciadas (WhatsApp/Direct/Messenger)
}

export interface MetricTotals {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
  leads?: number;
  purchases?: number;
  messages?: number;
}

export interface MetricsPayload {
  currency: string;
  totals: MetricTotals;
  campaigns: CampaignMetrics[];
  // "live" = API oficial; "sample" = dados de exemplo. Snapshots antigos
  // (sem o campo) eram de exemplo.
  source?: "live" | "sample";
}

export interface FetchParams {
  externalAccountId: string;
  credential: string | null; // token decifrado (ou null em modo sample)
  period: Period;
}

/** Conta de anúncios acessível pela credencial (para escolher na UI). */
export interface AdAccount {
  id: string;
  name: string;
  currency?: string;
}

export interface AdsProvider {
  platform: AdPlatform;
  fetchMetrics(params: FetchParams): Promise<MetricsPayload>;
}

/** Erro legível de API externa (mensagem pronta para mostrar na UI). */
export class AdsApiError extends Error {}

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

export function computeKpis(t: MetricTotals): Kpis {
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
  const totals = campaigns.reduce<MetricTotals>(
    (acc, c) => ({
      spend: acc.spend + c.spend,
      impressions: acc.impressions + c.impressions,
      clicks: acc.clicks + c.clicks,
      conversions: acc.conversions + c.conversions,
      revenue: acc.revenue + c.revenue,
      leads: (acc.leads ?? 0) + (c.leads ?? 0),
      purchases: (acc.purchases ?? 0) + (c.purchases ?? 0),
      messages: (acc.messages ?? 0) + (c.messages ?? 0),
    }),
    { spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 },
  );
  // Maiores investimentos primeiro.
  const sorted = [...campaigns].sort((a, b) => b.spend - a.spend);
  return { currency, totals, campaigns: sorted };
}
