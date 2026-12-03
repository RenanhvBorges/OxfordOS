import { PERIODS, type Period } from "@/lib/ads/types";
import { shopifyGraphql } from "./client";
import { periodRanges } from "./periods";
import type { SalesPayload, SalesUtmRow } from "./types";

/**
 * Coleta de vendas da Shopify (Admin GraphQL, escopo read_orders).
 *
 * Os pedidos são buscados UMA vez (da data mais antiga entre os períodos até
 * agora) e distribuídos nos 5 períodos em memória. Atenção: com apenas
 * read_orders a Shopify só devolve ~60 dias de pedidos — o "mês passado"
 * pode vir incompleto no fim do mês seguinte (read_all_orders resolve).
 */
const PAGE_SIZE = 50; // pequeno de propósito: o custo GraphQL cresce com os campos aninhados
const MAX_PAGES = 200; // trava de segurança (10 mil pedidos)

const SHOP_QUERY = `{ shop { currencyCode ianaTimezone } }`;

const ORDERS_QUERY = `
query Orders($query: String!, $cursor: String) {
  orders(first: ${PAGE_SIZE}, after: $cursor, query: $query, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes {
      createdAt
      cancelledAt
      test
      displayFinancialStatus
      currentTotalPriceSet { shopMoney { amount } }
      customerJourneySummary {
        lastVisit { utmParameters { source campaign } }
        firstVisit { utmParameters { source campaign } }
      }
    }
  }
}`;

interface UtmParams {
  source?: string | null;
  campaign?: string | null;
}
interface VisitNode {
  utmParameters?: UtmParams | null;
}
export interface OrderNode {
  createdAt: string;
  cancelledAt: string | null;
  test: boolean;
  displayFinancialStatus: string | null;
  currentTotalPriceSet: { shopMoney: { amount: string } };
  customerJourneySummary?: {
    lastVisit?: VisitNode | null;
    firstVisit?: VisitNode | null;
  } | null;
}

const PAID = new Set(["PAID", "PARTIALLY_PAID", "PARTIALLY_REFUNDED", "AUTHORIZED"]);
const PENDING = new Set(["PENDING"]);

function clean(v: string | null | undefined): string {
  return (v ?? "").trim().toLowerCase();
}

/**
 * UTM do pedido: último clique; se ele não tiver UTM, cai para o primeiro
 * (a visita em que o cliente chegou pela campanha).
 */
export function orderUtm(order: OrderNode): { source: string; campaign: string } {
  const journey = order.customerJourneySummary;
  for (const visit of [journey?.lastVisit, journey?.firstVisit]) {
    const source = clean(visit?.utmParameters?.source);
    const campaign = clean(visit?.utmParameters?.campaign);
    if (source || campaign) return { source, campaign };
  }
  return { source: "", campaign: "" };
}

/** Agrega os pedidos de uma janela em um snapshot de vendas. */
export function buildSalesPayload(
  orders: OrderNode[],
  range: { start: Date; end: Date },
  currency: string,
  timezone: string,
): SalesPayload {
  const totals = { orders: 0, revenue: 0, pendingOrders: 0, pendingRevenue: 0 };
  const tracked = { orders: 0, revenue: 0 };
  const byUtm = new Map<string, SalesUtmRow>();

  for (const o of orders) {
    if (o.test || o.cancelledAt) continue;
    const created = new Date(o.createdAt);
    if (created < range.start || created >= range.end) continue;
    const status = o.displayFinancialStatus ?? "";
    const amount = Number(o.currentTotalPriceSet.shopMoney.amount || 0);

    if (PENDING.has(status)) {
      totals.pendingOrders += 1;
      totals.pendingRevenue += amount;
      continue;
    }
    if (!PAID.has(status)) continue;

    totals.orders += 1;
    totals.revenue += amount;
    const { source, campaign } = orderUtm(o);
    if (source || campaign) {
      tracked.orders += 1;
      tracked.revenue += amount;
      const key = `${source}\u0000${campaign}`;
      const row = byUtm.get(key) ?? { source, campaign, orders: 0, revenue: 0 };
      row.orders += 1;
      row.revenue += amount;
      byUtm.set(key, row);
    }
  }

  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    source: "live",
    currency,
    timezone,
    totals: {
      orders: totals.orders,
      revenue: round(totals.revenue),
      pendingOrders: totals.pendingOrders,
      pendingRevenue: round(totals.pendingRevenue),
    },
    tracked: { orders: tracked.orders, revenue: round(tracked.revenue) },
    utm: [...byUtm.values()]
      .map((r) => ({ ...r, revenue: round(r.revenue) }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 300),
  };
}

/** Busca os pedidos da loja desde `since` e devolve um payload por período. */
export async function collectShopifySales(
  shop: string,
  token: string,
): Promise<Record<Period, SalesPayload>> {
  const { shop: info } = await shopifyGraphql<{
    shop: { currencyCode: string; ianaTimezone: string };
  }>(shop, token, SHOP_QUERY);

  const ranges = periodRanges(new Date(), info.ianaTimezone);
  const since = PERIODS.map((p) => ranges[p].start).reduce((a, b) => (a < b ? a : b));

  const orders: OrderNode[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data: {
      orders: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: OrderNode[];
      };
    } = await shopifyGraphql(shop, token, ORDERS_QUERY, {
      query: `created_at:>=${since.toISOString()}`,
      cursor,
    });
    orders.push(...data.orders.nodes);
    if (!data.orders.pageInfo.hasNextPage) break;
    cursor = data.orders.pageInfo.endCursor;
  }

  const out = {} as Record<Period, SalesPayload>;
  for (const p of PERIODS) {
    out[p] = buildSalesPayload(orders, ranges[p], info.currencyCode, info.ianaTimezone);
  }
  return out;
}
