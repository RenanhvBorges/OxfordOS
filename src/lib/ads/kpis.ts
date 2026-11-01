import type { MetricTotals } from "./types";
import { eventLabel, eventPlatform } from "./events";
import { evaluate, parseFormula, type Expr } from "./formula";

/**
 * Catálogo de KPIs do dashboard de performance. Fonte única para os tiles, os
 * gráficos e a personalização do PM (sem I/O: usado no servidor e no cliente).
 *
 * Três famílias de chave:
 *   - base: "spend", "roas", "ctr"… (KPI_LIST);
 *   - evento de conversão: "ev:<evento>" (quantidade), "evv:<evento>" (valor)
 *     e "evc:<evento>" (custo por evento) — ver ads/events.ts;
 *   - métrica personalizada: "cm:<id>" (fórmula criada pelo usuário).
 */
export type KpiFormat = "currency" | "number" | "percent" | "ratio";

export const KPI_FORMATS: { value: KpiFormat; label: string }[] = [
  { value: "number", label: "Número" },
  { value: "percent", label: "Porcentagem" },
  { value: "currency", label: "Moeda (R$)" },
  { value: "ratio", label: "Multiplicador (x)" },
];

export type KpiGroup = "base" | "evento" | "personalizada";

export interface KpiDef {
  key: string;
  label: string;
  /** Texto curto para eixo/tooltip. */
  short: string;
  format: KpiFormat;
  group?: KpiGroup;
  /** Só existe nestas plataformas (ausente = todas). */
  platforms?: readonly string[];
  /** Pode ser somado entre plataformas/campanhas (serve para rosca/pizza). */
  additive?: boolean;
  /** Valor a partir dos totais (null = indefinido, ex: divisão por zero). */
  value: (t: MetricTotals) => number | null;
}

export type KpiKey = string;

const div = (a: number, b: number) => (b > 0 ? a / b : null);
const META_ONLY = ["meta_ads", "geral"] as const;

const BASE_DEFS: Omit<KpiDef, "group">[] = [
  { key: "spend", additive: true, label: "Investimento", short: "Investimento", format: "currency", value: (t) => t.spend },
  { key: "revenue", additive: true, label: "Receita", short: "Receita", format: "currency", value: (t) => t.revenue },
  { key: "roas", label: "ROAS", short: "ROAS", format: "ratio", value: (t) => div(t.revenue, t.spend) },
  { key: "conversions", additive: true, label: "Resultados", short: "Resultados", format: "number", value: (t) => t.conversions },
  { key: "cpa", label: "Custo por resultado", short: "Custo/resultado", format: "currency", value: (t) => div(t.spend, t.conversions) },
  { key: "leads", additive: true, label: "Leads", short: "Leads", format: "number", value: (t) => t.leads ?? null },
  { key: "cpl", label: "Custo por lead (CPL)", short: "CPL", format: "currency", value: (t) => (t.leads === undefined ? null : div(t.spend, t.leads)) },
  { key: "purchases", additive: true, label: "Compras", short: "Compras", format: "number", value: (t) => t.purchases ?? null },
  { key: "costPerPurchase", label: "Custo por compra", short: "Custo/compra", format: "currency", value: (t) => (t.purchases === undefined ? null : div(t.spend, t.purchases)) },
  { key: "messages", additive: true, label: "Conversas iniciadas", short: "Conversas", format: "number", platforms: META_ONLY, value: (t) => t.messages ?? null },
  { key: "costPerMessage", label: "Custo por conversa", short: "Custo/conversa", format: "currency", platforms: META_ONLY, value: (t) => (t.messages === undefined ? null : div(t.spend, t.messages)) },
  { key: "impressions", additive: true, label: "Impressões", short: "Impressões", format: "number", value: (t) => t.impressions },
  { key: "clicks", additive: true, label: "Cliques", short: "Cliques", format: "number", value: (t) => t.clicks },
  { key: "ctr", label: "CTR", short: "CTR", format: "percent", value: (t) => div(t.clicks, t.impressions) },
  { key: "cpc", label: "CPC", short: "CPC", format: "currency", value: (t) => div(t.spend, t.clicks) },
  { key: "cpm", label: "CPM (custo por mil impressões)", short: "CPM", format: "currency", value: (t) => { const v = div(t.spend, t.impressions); return v === null ? null : v * 1000; } },
  { key: "convRate", label: "Taxa de conversão", short: "Taxa de conv.", format: "percent", value: (t) => div(t.conversions, t.clicks) },
];

export const KPI_LIST: readonly KpiDef[] = BASE_DEFS.map((k) => ({ ...k, group: "base" }));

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

// ---------------------------------------------------------------------------
// Eventos de conversão e métricas personalizadas
// ---------------------------------------------------------------------------

const EVENT_KPI_RE = /^(ev|evv|evc):((?:std|meta|gads)\.[A-Za-z0-9_.-]{1,120})$/;
const CUSTOM_KPI_RE = /^cm:[0-9a-f-]{36}$/;

export type EventMeasure = "ev" | "evv" | "evc";

export const EVENT_MEASURE_LABEL: Record<EventMeasure, string> = {
  ev: "Quantidade",
  evv: "Valor",
  evc: "Custo por evento",
};

export function parseEventKpi(key: string): { measure: EventMeasure; event: string } | null {
  const m = EVENT_KPI_RE.exec(key);
  return m ? { measure: m[1] as EventMeasure, event: m[2] } : null;
}

export function isValidKpiKey(key: unknown): key is string {
  return (
    typeof key === "string" &&
    (key in KPI_BY_KEY || EVENT_KPI_RE.test(key) || CUSTOM_KPI_RE.test(key))
  );
}

const PLATFORM_SUFFIX: Record<string, string> = { meta_ads: " (Meta)", google_ads: " (Google)" };

function eventDef(key: string, labels: Record<string, string>): KpiDef | null {
  const parsed = parseEventKpi(key);
  if (!parsed) return null;
  const { measure, event } = parsed;
  const platform = eventPlatform(event);
  const name = eventLabel(event, labels) + (PLATFORM_SUFFIX[platform] ?? "");
  const count = (t: MetricTotals) => (t.events === undefined ? null : (t.events[event] ?? 0));
  const base = {
    key,
    group: "evento" as const,
    platforms: platform === "std" ? undefined : [platform, "geral"],
  };
  if (measure === "ev") {
    return { ...base, label: name, short: name, format: "number", additive: true, value: count };
  }
  if (measure === "evv") {
    return {
      ...base,
      label: `${name} · valor`,
      short: `${name} · valor`,
      format: "currency",
      additive: true,
      value: (t) => (t.eventValues === undefined ? null : (t.eventValues[event] ?? 0)),
    };
  }
  return {
    ...base,
    label: `${name} · custo por evento`,
    short: `Custo · ${name}`,
    format: "currency",
    value: (t) => {
      const n = count(t);
      return n === null ? null : div(t.spend, n);
    },
  };
}

export interface CustomMetricDef {
  id: string;
  name: string;
  formula: string;
  format: KpiFormat;
}

export interface KpiCatalog {
  get(key: string): KpiDef | null;
  custom: CustomMetricDef[];
  eventLabels: Record<string, string>;
}

/** Variáveis aceitas numa fórmula: KPIs base e de evento (não outra fórmula). */
export function isFormulaVariable(key: string): boolean {
  return key in KPI_BY_KEY || EVENT_KPI_RE.test(key);
}

export function buildKpiCatalog(
  opts: { custom?: CustomMetricDef[]; eventLabels?: Record<string, string> } = {},
): KpiCatalog {
  const custom = opts.custom ?? [];
  const eventLabels = opts.eventLabels ?? {};
  const cache = new Map<string, KpiDef | null>();

  const baseOrEvent = (key: string): KpiDef | null =>
    KPI_BY_KEY[key] ?? eventDef(key, eventLabels);

  function customDef(key: string): KpiDef | null {
    const m = custom.find((c) => `cm:${c.id}` === key);
    if (!m) return null;
    let ast: Expr | null = null;
    try {
      ast = parseFormula(m.formula);
    } catch {
      ast = null;
    }
    return {
      key,
      label: m.name,
      short: m.name,
      format: m.format,
      group: "personalizada",
      value: (t) =>
        ast
          ? evaluate(ast, (v) => (isFormulaVariable(v) ? (baseOrEvent(v)?.value(t) ?? null) : null))
          : null,
    };
  }

  return {
    custom,
    eventLabels,
    get(key) {
      if (!cache.has(key)) {
        cache.set(key, key.startsWith("cm:") ? customDef(key) : baseOrEvent(key));
      }
      return cache.get(key)!;
    },
  };
}

export const BASE_CATALOG = buildKpiCatalog();

export interface KpiOption {
  key: string;
  label: string;
}
export interface KpiOptionGroup {
  label: string;
  options: KpiOption[];
}

/**
 * KPIs para escolher (seletores de gráfico e de tiles), em grupos. `events`
 * são os eventos oferecidos (ver eventOptions); `additiveOnly` para a rosca.
 */
export function kpiOptionGroups(
  catalog: KpiCatalog,
  events: { key: string }[],
  opts: { additiveOnly?: boolean } = {},
): KpiOptionGroup[] {
  const ok = (def: KpiDef | null): def is KpiDef =>
    Boolean(def) && (!opts.additiveOnly || Boolean(def!.additive));
  const toOpt = (d: KpiDef) => ({ key: d.key, label: d.label });
  const groups: KpiOptionGroup[] = [
    { label: "Métricas", options: KPI_LIST.filter(ok).map(toOpt) },
  ];
  for (const measure of ["ev", "evv", "evc"] as const) {
    const options = events.map((e) => catalog.get(`${measure}:${e.key}`)).filter(ok).map(toOpt);
    if (options.length) {
      groups.push({ label: `Eventos de conversão · ${EVENT_MEASURE_LABEL[measure].toLowerCase()}`, options });
    }
  }
  const custom = catalog.custom.map((c) => catalog.get(`cm:${c.id}`)).filter(ok).map(toOpt);
  if (custom.length) groups.push({ label: "Métricas personalizadas", options: custom });
  return groups;
}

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
  const ev = parseEventKpi(key);
  if (ev) return ev.measure !== "evc";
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
  if (!raw || !isValidKpiKey(raw.kpi)) return null;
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
  const kpi = type === "donut" && !isAdditiveKpi(raw.kpi) ? "spend" : raw.kpi;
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
  catalog: KpiCatalog = BASE_CATALOG,
): number | null {
  const def = catalog.get(key);
  if (!def) return null;
  if (def.platforms && !def.platforms.includes(platform)) return null;
  return def.value(totals);
}

/** Mantém só chaves conhecidas, sem repetição, na ordem recebida. */
export function sanitizeKpiKeys(input: unknown, max: number): KpiKey[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: KpiKey[] = [];
  for (const k of input) {
    if (isValidKpiKey(k) && !seen.has(k)) {
      seen.add(k);
      out.push(k);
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
