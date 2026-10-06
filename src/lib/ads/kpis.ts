import type { MetricTotals } from "./types";

/**
 * Catálogo de KPIs do dashboard de performance. Fonte única para os tiles, os
 * gráficos e a personalização do PM (sem I/O: usado no servidor e no cliente).
 */
export type KpiFormat = "currency" | "number" | "percent" | "ratio";

export interface KpiDef {
  key: string;
  label: string;
  /** Texto curto para eixo/tooltip. */
  short: string;
  format: KpiFormat;
  /** Só existe para plataformas que detalham o resultado (Meta). */
  breakdown?: boolean;
  /** Pode ser somado entre plataformas/campanhas (serve para rosca/pizza). */
  additive?: boolean;
  /** Valor a partir dos totais (null = indefinido, ex: divisão por zero). */
  value: (t: MetricTotals) => number | null;
}

const div = (a: number, b: number) => (b > 0 ? a / b : null);

export const KPI_LIST = [
  { key: "spend", additive: true, label: "Investimento", short: "Investimento", format: "currency", value: (t) => t.spend },
  { key: "revenue", additive: true, label: "Receita", short: "Receita", format: "currency", value: (t) => t.revenue },
  { key: "roas", label: "ROAS", short: "ROAS", format: "ratio", value: (t) => div(t.revenue, t.spend) },
  { key: "conversions", additive: true, label: "Resultados", short: "Resultados", format: "number", value: (t) => t.conversions },
  { key: "cpa", label: "Custo por resultado", short: "Custo/resultado", format: "currency", value: (t) => div(t.spend, t.conversions) },
  { key: "leads", additive: true, label: "Leads", short: "Leads", format: "number", breakdown: true, value: (t) => t.leads ?? 0 },
  { key: "cpl", label: "Custo por lead (CPL)", short: "CPL", format: "currency", breakdown: true, value: (t) => div(t.spend, t.leads ?? 0) },
  { key: "purchases", additive: true, label: "Compras", short: "Compras", format: "number", breakdown: true, value: (t) => t.purchases ?? 0 },
  { key: "costPerPurchase", label: "Custo por compra", short: "Custo/compra", format: "currency", breakdown: true, value: (t) => div(t.spend, t.purchases ?? 0) },
  { key: "messages", additive: true, label: "Conversas iniciadas", short: "Conversas", format: "number", breakdown: true, value: (t) => t.messages ?? 0 },
  { key: "costPerMessage", label: "Custo por conversa", short: "Custo/conversa", format: "currency", breakdown: true, value: (t) => div(t.spend, t.messages ?? 0) },
  { key: "impressions", additive: true, label: "Impressões", short: "Impressões", format: "number", value: (t) => t.impressions },
  { key: "clicks", additive: true, label: "Cliques", short: "Cliques", format: "number", value: (t) => t.clicks },
  { key: "ctr", label: "CTR", short: "CTR", format: "percent", value: (t) => div(t.clicks, t.impressions) },
  { key: "cpc", label: "CPC", short: "CPC", format: "currency", value: (t) => div(t.spend, t.clicks) },
  { key: "cpm", label: "CPM (custo por mil impressões)", short: "CPM", format: "currency", value: (t) => { const v = div(t.spend, t.impressions); return v === null ? null : v * 1000; } },
  { key: "convRate", label: "Taxa de conversão", short: "Taxa de conv.", format: "percent", value: (t) => div(t.conversions, t.clicks) },
] as const satisfies readonly KpiDef[];

export type KpiKey = (typeof KPI_LIST)[number]["key"];

export const KPI_BY_KEY: Record<string, KpiDef> = Object.fromEntries(
  KPI_LIST.map((k) => [k.key, k]),
);

/** Conjunto padrão — o mesmo que o portal do cliente sempre mostra. */
export const DEFAULT_KPIS: KpiKey[] = [
  "spend",
  "conversions",
  "cpa",
  "roas",
  "impressions",
  "clicks",
  "ctr",
  "cpc",
];

export const MAX_KPIS = 12;
export const MAX_CHARTS = 12;

/** Plataformas que detalham leads/compras/conversas ("geral" inclui a Meta). */
const BREAKDOWN_PLATFORMS = new Set(["meta_ads", "geral"]);

// ---------------------------------------------------------------------------
// Gráficos do dashboard interno
// ---------------------------------------------------------------------------

export const CHART_TYPES = ["line", "bar", "donut"] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export const CHART_TYPE_LABEL: Record<ChartType, string> = {
  line: "Linha",
  bar: "Barras",
  donut: "Rosca",
};

/**
 * Visão do gráfico: "comparar" (padrão) mostra uma série por plataforma; ou
 * uma plataforma específica. Com uma só plataforma conectada, equivale a ela.
 */
export const CHART_SCOPES = ["comparar", "meta_ads", "google_ads"] as const;
export type ChartScope = (typeof CHART_SCOPES)[number];

/** Rosca: dividir por plataforma ou por campanha. */
export const DONUT_DIMENSIONS = ["platform", "campaign"] as const;
export type DonutDimension = (typeof DONUT_DIMENSIONS)[number];

export interface ChartSpec {
  kpi: KpiKey;
  type: ChartType;
  scope: ChartScope;
  /** Só para rosca. */
  by: DonutDimension;
}

/** Gráficos padrão: evolução do investimento e dos resultados + rosca por campanha. */
export const DEFAULT_CHARTS: ChartSpec[] = [
  { kpi: "spend", type: "line", scope: "comparar", by: "campaign" },
  { kpi: "conversions", type: "line", scope: "comparar", by: "campaign" },
  { kpi: "spend", type: "donut", scope: "comparar", by: "campaign" },
];

export function isAdditiveKpi(key: string): boolean {
  return Boolean(KPI_BY_KEY[key]?.additive);
}

/** Aceita o formato antigo (só a chave do KPI) e o novo (objeto). */
export function normalizeChartSpec(input: unknown): ChartSpec | null {
  const raw =
    typeof input === "string"
      ? { kpi: input }
      : input && typeof input === "object"
        ? (input as Record<string, unknown>)
        : null;
  if (!raw || typeof raw.kpi !== "string" || !(raw.kpi in KPI_BY_KEY)) return null;
  const type = (CHART_TYPES as readonly string[]).includes(raw.type as string)
    ? (raw.type as ChartType)
    : "line";
  const scope = (CHART_SCOPES as readonly string[]).includes(raw.scope as string)
    ? (raw.scope as ChartScope)
    : "comparar"; // inclui o antigo "geral" (removido)
  const by = (DONUT_DIMENSIONS as readonly string[]).includes(raw.by as string)
    ? (raw.by as DonutDimension)
    : "campaign";
  // Rosca só faz sentido para valores que se somam (não para ROAS, CTR, custo…).
  const kpi = (type === "donut" && !isAdditiveKpi(raw.kpi) ? "spend" : raw.kpi) as KpiKey;
  return { kpi, type, scope, by };
}

export function sanitizeCharts(input: unknown, max = MAX_CHARTS): ChartSpec[] {
  if (!Array.isArray(input)) return [];
  const out: ChartSpec[] = [];
  for (const item of input) {
    const spec = normalizeChartSpec(item);
    if (spec) out.push(spec);
    if (out.length >= max) break;
  }
  return out;
}

/** Valor do KPI para uma plataforma (null = não se aplica / indefinido). */
export function kpiValue(
  key: string,
  totals: MetricTotals,
  platform: string,
): number | null {
  const def = KPI_BY_KEY[key];
  if (!def) return null;
  if (def.breakdown && !BREAKDOWN_PLATFORMS.has(platform)) return null;
  return def.value(totals);
}

/** Mantém só chaves conhecidas, sem repetição, na ordem recebida. */
export function sanitizeKpiKeys(input: unknown, max: number): KpiKey[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: KpiKey[] = [];
  for (const k of input) {
    if (typeof k === "string" && k in KPI_BY_KEY && !seen.has(k)) {
      seen.add(k);
      out.push(k as KpiKey);
      if (out.length >= max) break;
    }
  }
  return out;
}

/** Configuração efetiva do dashboard interno (cai no padrão se não houver). */
export function resolveDashboardConfig(
  config: { kpis?: string[]; charts?: unknown[] } | null | undefined,
): { kpis: KpiKey[]; charts: ChartSpec[]; customKpis: boolean } {
  const kpis = sanitizeKpiKeys(config?.kpis, MAX_KPIS);
  return {
    kpis: kpis.length > 0 ? kpis : DEFAULT_KPIS,
    charts: config?.charts ? sanitizeCharts(config.charts) : DEFAULT_CHARTS,
    customKpis: kpis.length > 0,
  };
}
