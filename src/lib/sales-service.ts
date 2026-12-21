import { clientIntegrations, metricSnapshots } from "@/db/schema";
import { and, desc, eq } from "drizzle-orm";
import { withTenant } from "./db/tenant";
import { PERIODS, type Period } from "./ads/types";
import type { AdPlatform } from "@/db/schema";
import { SHOPIFY_PLATFORM, type PerformanceBlock } from "./metrics-service";
import { attributeSales, campaignKey, type AdCampaignRef } from "./shopify/attribution";
import type { SalesPayload, SalesUtmRow } from "./shopify/types";

/**
 * Visão "Vendas × Campanhas": cruza o último snapshot de vendas da Shopify
 * com os snapshots das plataformas de anúncio do mesmo cliente/período.
 * Tudo calculado na leitura (nada novo é armazenado).
 */
export interface CampaignSalesRow {
  platform: AdPlatform;
  platformLabel: string;
  campaignId: string;
  campaignName: string;
  spend: number;
  /** Receita que a própria plataforma de anúncio atribui à campanha. */
  adRevenue: number;
  /** Vendas da Shopify atribuídas à campanha pelo UTM. */
  orders: number;
  revenue: number;
  /** ROAS real: receita Shopify (UTM) ÷ investimento. */
  roas: number;
  /** Custo por pedido real. */
  cpa: number;
}

export interface SalesPeriodView {
  currency: string;
  orders: number;
  revenue: number;
  aov: number;
  pendingOrders: number;
  pendingRevenue: number;
  /** Investimento somado de todas as plataformas (null se não há dado de anúncios). */
  adSpend: number | null;
  /** Moeda dos anúncios diferente da loja: ROAS/CPA não são calculados. */
  currencyMismatch: boolean;
  /** ROAS geral (MER): receita total da loja ÷ investimento total. */
  roas: number | null;
  costPerOrder: number | null;
  trackedOrders: number;
  trackedRevenue: number;
  /** Parte da receita ligada a uma campanha conhecida. */
  matchedOrders: number;
  matchedRevenue: number;
  campaigns: CampaignSalesRow[];
  /** UTMs que não bateram com nenhuma campanha (para corrigir o padrão de UTM). */
  unmatched: SalesUtmRow[];
}

export interface SalesBlock {
  shopDomain: string;
  status: string;
  collectedAt: string | null;
  error: string | null;
  periods: Partial<Record<Period, SalesPeriodView>>;
}

function buildPeriodView(
  sales: SalesPayload,
  adBlocks: PerformanceBlock[],
  period: Period,
): SalesPeriodView {
  const refs: AdCampaignRef[] = [];
  const adRows: {
    platform: AdPlatform;
    label: string;
    currency: string;
    c: { campaignId: string; campaignName: string; spend: number; revenue: number };
  }[] = [];
  let adSpend = 0;
  let hasAds = false;
  let currencyMismatch = false;

  for (const block of adBlocks) {
    const payload = block.periods[period];
    if (!payload) continue;
    hasAds = true;
    adSpend += payload.totals.spend;
    if (payload.currency !== sales.currency && payload.totals.spend > 0) currencyMismatch = true;
    for (const c of payload.campaigns) {
      refs.push({ platform: block.platform, id: c.campaignId, name: c.campaignName });
      adRows.push({ platform: block.platform, label: block.label, currency: payload.currency, c });
    }
  }

  const { byCampaign, unmatched } = attributeSales(sales.utm, refs);
  let matchedOrders = 0;
  let matchedRevenue = 0;
  for (const v of byCampaign.values()) {
    matchedOrders += v.orders;
    matchedRevenue += v.revenue;
  }

  const campaigns: CampaignSalesRow[] = adRows
    .map(({ platform, label, currency, c }) => {
      const hit = byCampaign.get(campaignKey(platform, c.campaignId));
      const orders = hit?.orders ?? 0;
      const revenue = hit?.revenue ?? 0;
      const sameCurrency = currency === sales.currency;
      return {
        platform,
        platformLabel: label,
        campaignId: c.campaignId,
        campaignName: c.campaignName,
        spend: c.spend,
        adRevenue: c.revenue,
        orders,
        revenue,
        roas: sameCurrency && c.spend > 0 ? revenue / c.spend : 0,
        cpa: sameCurrency && orders > 0 ? c.spend / orders : 0,
      };
    })
    // Quem vendeu primeiro; depois por investimento.
    .sort((a, b) => b.revenue - a.revenue || b.spend - a.spend);

  const canCompare = hasAds && !currencyMismatch;
  return {
    currency: sales.currency,
    orders: sales.totals.orders,
    revenue: sales.totals.revenue,
    aov: sales.totals.orders > 0 ? sales.totals.revenue / sales.totals.orders : 0,
    pendingOrders: sales.totals.pendingOrders,
    pendingRevenue: sales.totals.pendingRevenue,
    adSpend: hasAds ? adSpend : null,
    currencyMismatch,
    roas: canCompare && adSpend > 0 ? sales.totals.revenue / adSpend : null,
    costPerOrder: canCompare && sales.totals.orders > 0 ? adSpend / sales.totals.orders : null,
    trackedOrders: sales.tracked.orders,
    trackedRevenue: sales.tracked.revenue,
    matchedOrders,
    matchedRevenue,
    campaigns,
    unmatched: unmatched.slice(0, 15),
  };
}

/**
 * Monta o bloco de vendas do cliente (null se não há loja Shopify conectada).
 * `adBlocks` vem de buildPerformanceBlocks (evita repetir as queries).
 */
export async function buildSalesBlock(
  organizationId: string,
  clientId: string,
  adBlocks: PerformanceBlock[],
): Promise<SalesBlock | null> {
  const loaded = await withTenant(organizationId, async (tx) => {
    const [integration] = await tx
      .select()
      .from(clientIntegrations)
      .where(
        and(
          eq(clientIntegrations.organizationId, organizationId),
          eq(clientIntegrations.clientId, clientId),
          eq(clientIntegrations.platform, SHOPIFY_PLATFORM),
        ),
      )
      .limit(1);
    if (!integration || integration.status === "pausada") return null;

    const snapshots = await tx
      .selectDistinctOn([metricSnapshots.period])
      .from(metricSnapshots)
      .where(
        and(
          eq(metricSnapshots.organizationId, organizationId),
          eq(metricSnapshots.clientId, clientId),
          eq(metricSnapshots.integrationId, integration.id),
        ),
      )
      .orderBy(metricSnapshots.period, desc(metricSnapshots.collectedAt));
    return { integration, snapshots };
  });
  if (!loaded) return null;
  const { integration, snapshots } = loaded;

  const periods: Partial<Record<Period, SalesPeriodView>> = {};
  let collectedAt: string | null = null;
  for (const snap of snapshots) {
    if (!(PERIODS as readonly string[]).includes(snap.period)) continue;
    const period = snap.period as Period;
    periods[period] = buildPeriodView(snap.payload as SalesPayload, adBlocks, period);
    const iso = snap.collectedAt.toISOString();
    if (!collectedAt || iso > collectedAt) collectedAt = iso;
  }

  return {
    shopDomain: integration.externalAccountId,
    status: integration.status,
    collectedAt,
    error: integration.lastError,
    periods,
  };
}
