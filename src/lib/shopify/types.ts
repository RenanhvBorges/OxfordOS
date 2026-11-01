/**
 * Dados de vendas da Shopify guardados como snapshot (metric_snapshots,
 * platform = "shopify"). Um snapshot por período, no mesmo molde das
 * plataformas de anúncio.
 */
export interface SalesUtmRow {
  /** utm_source em minúsculas ("" quando ausente). */
  source: string;
  /** utm_campaign em minúsculas ("" quando ausente). */
  campaign: string;
  orders: number;
  revenue: number;
}

export interface SalesPayload {
  source: "live";
  /** Moeda da loja (os valores já vêm nela). */
  currency: string;
  timezone: string;
  totals: {
    /** Pedidos pagos (exclui teste, cancelados, pendentes e reembolsados). */
    orders: number;
    /** Receita líquida de reembolsos dos pedidos pagos (com frete e impostos). */
    revenue: number;
    /** Pedidos ainda pendentes de pagamento (ex: Pix/boleto) — fora de orders. */
    pendingOrders: number;
    pendingRevenue: number;
  };
  /** Pedidos pagos que chegaram com algum UTM (source ou campaign). */
  tracked: { orders: number; revenue: number };
  /** Vendas por (utm_source, utm_campaign), maiores receitas primeiro. */
  utm: SalesUtmRow[];
}
