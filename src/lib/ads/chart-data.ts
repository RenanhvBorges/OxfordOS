import { combineBlocks, sameCurrency, type BlockLike } from "./combine";
import {
  KPI_BY_KEY,
  kpiValue,
  isAdditiveKpi,
  type ChartScope,
  type DonutDimension,
} from "./kpis";
import { fillDailyGaps, type DailyPoint, type MetricTotals, type Period } from "./types";

/**
 * Dados dos gráficos (lógica pura, sem React): séries diárias por visão
 * (geral / plataforma / comparar) e fatias de rosca (por plataforma/campanha).
 */

// Cores por entidade (validadas com o validador de paleta, superfície branca).
// Plataformas têm cor fixa: o mesmo azul/terracota do dashboard semanal da Oxford.
export const PLATFORM_COLOR: Record<string, string> = {
  meta_ads: "#4f66b8",
  google_ads: "#d97757",
  geral: "#4f66b8",
};
// Campanhas (rosca): ordem fixa validada (validador de paleta, superfície branca).
export const CAMPAIGN_COLORS = ["#4f66b8", "#d97757", "#6b5bd6", "#1baf7a", "#008300", "#eda100"];
export const OTHERS_COLOR = "#c0c6dc";
export const MAX_SLICES = CAMPAIGN_COLORS.length; // 6 fatias; acima disso: 5 + "Outras"

export interface Series {
  key: string;
  label: string;
  platform: string;
  color: string;
  /** Valor por dia (null = sem dado / indefinido). */
  values: (number | null)[];
}

/** Motivo da falha: "no-data"/"no-daily" são situações internas (falta sincronizar). */
export type FailKind = "no-data" | "no-daily" | "short" | "invalid";

export type TimeSeriesResult =
  | { ok: true; dates: string[]; series: Series[]; currency: string; stackable: boolean }
  | { ok: false; note: string; kind: FailKind };

export interface Slice {
  key: string;
  label: string;
  platform: string | null;
  color: string;
  value: number;
}

export type DonutResult =
  | { ok: true; slices: Slice[]; total: number; currency: string }
  | { ok: false; note: string; kind: FailKind };

export interface ScopeOption {
  value: ChartScope;
  label: string;
}

/** Visões disponíveis para os blocos atuais. */
export function scopeOptions(blocks: BlockLike[]): ScopeOption[] {
  const out: ScopeOption[] = [{ value: "geral", label: "Todas as plataformas" }];
  if (blocks.length >= 2 && sameCurrency(blocks)) {
    out.push({ value: "comparar", label: "Comparar plataformas" });
  }
  for (const b of blocks) out.push({ value: b.platform as ChartScope, label: b.label });
  // "Geral" só soma de verdade com moeda única; com moedas diferentes some.
  return blocks.length >= 2 && !sameCurrency(blocks) ? out.slice(1) : out;
}

/** Blocos que a visão escolhida usa (null = indisponível). */
function targetBlocks(blocks: BlockLike[], scope: ChartScope): BlockLike[] | null {
  if (scope === "geral") {
    if (blocks.length === 1) return blocks;
    const combined = combineBlocks(blocks);
    return combined ? [combined] : null;
  }
  if (scope === "comparar") {
    return blocks.length >= 2 && sameCurrency(blocks) ? blocks : null;
  }
  const one = blocks.find((b) => b.platform === scope);
  return one ? [one] : null;
}

const NO_DATA = "Sem dados coletados para esta visão e período. Use “Sincronizar” nas integrações do cliente.";

export function buildTimeSeries(
  blocks: BlockLike[],
  period: Period,
  scope: ChartScope,
  kpi: string,
): TimeSeriesResult {
  if (!KPI_BY_KEY[kpi]) return { ok: false, note: "KPI desconhecido.", kind: "invalid" };
  const targets = targetBlocks(blocks, scope);
  if (!targets) {
    return { ok: false, note: "Visão indisponível (plataformas em moedas diferentes ou sem dados).", kind: "invalid" };
  }

  const parts = targets.map((b) => ({ b, payload: b.periods[period] }));
  if (parts.some((p) => !p.payload)) return { ok: false, note: NO_DATA, kind: "no-data" };
  const missing = parts.find((p) => !p.payload!.daily);
  if (missing) {
    return {
      ok: false,
      kind: "no-daily",
      note: missing.payload!.dailyError
        ? `Não foi possível coletar a série diária: ${missing.payload!.dailyError}`
        : "Clique em “Sincronizar” nas integrações do cliente para gerar os gráficos.",
    };
  }

  const dailies = parts.map((p) => fillDailyGaps(p.payload!.daily!));
  const dates = [...new Set(dailies.flatMap((d) => d.map((x) => x.date)))].sort();
  if (dates.length < 2) {
    return {
      ok: false,
      note: "Os gráficos mostram a evolução dia a dia — escolha um período de 7 dias ou mais.",
      kind: "short",
    };
  }

  const series: Series[] = parts.map((p, i) => {
    const byDate = new Map<string, DailyPoint>(dailies[i].map((d) => [d.date, d]));
    return {
      key: p.b.platform,
      label: scope === "geral" ? "Geral" : p.b.label,
      platform: p.b.platform,
      color: PLATFORM_COLOR[p.b.platform] ?? PLATFORM_COLOR.geral,
      values: dates.map((date) => {
        const point = byDate.get(date);
        return point ? kpiValue(kpi, point, p.b.platform) : null;
      }),
    };
  });

  return {
    ok: true,
    dates,
    series,
    currency: parts[0].payload!.currency,
    // Empilhar só faz sentido para valores que se somam e com 2+ séries.
    stackable: series.length > 1 && isAdditiveKpi(kpi),
  };
}

function asTotals(c: {
  spend: number; impressions: number; clicks: number; conversions: number; revenue: number;
  leads?: number; purchases?: number; messages?: number;
}): MetricTotals {
  return c;
}

export function buildDonut(
  blocks: BlockLike[],
  period: Period,
  scope: ChartScope,
  by: DonutDimension,
  kpi: string,
): DonutResult {
  if (!isAdditiveKpi(kpi)) {
    return { ok: false, note: "Rosca só funciona com valores que se somam (investimento, resultados, cliques…).", kind: "invalid" };
  }
  // Rosca soma entre plataformas: exige moeda única.
  if (blocks.length >= 2 && !sameCurrency(blocks)) {
    return { ok: false, note: "Plataformas em moedas diferentes: não dá para somar numa rosca.", kind: "invalid" };
  }

  const withData = blocks.filter((b) => b.periods[period]);
  if (withData.length === 0) return { ok: false, note: NO_DATA, kind: "no-data" };
  const currency = withData[0].periods[period]!.currency;

  let slices: Slice[];
  if (by === "platform") {
    slices = withData
      .map((b) => ({
        key: b.platform,
        label: b.label,
        platform: b.platform,
        color: PLATFORM_COLOR[b.platform] ?? OTHERS_COLOR,
        value: kpiValue(kpi, b.periods[period]!.totals, b.platform) ?? 0,
      }))
      .filter((s) => s.value > 0)
      .sort((a, b) => b.value - a.value);
  } else {
    const scoped =
      scope === "geral" || scope === "comparar"
        ? withData
        : withData.filter((b) => b.platform === scope);
    if (scoped.length === 0) return { ok: false, note: NO_DATA, kind: "no-data" };
    const items = scoped
      .flatMap((b) =>
        b.periods[period]!.campaigns.map((c) => ({
          key: `${b.platform}:${c.campaignId || c.campaignName}`,
          label: c.campaignName,
          platform: b.platform,
          value: kpiValue(kpi, asTotals(c), b.platform) ?? 0,
        })),
      )
      .filter((x) => x.value > 0)
      .sort((a, b) => b.value - a.value);
    // Até 6 campanhas: todas. Acima disso: as 5 maiores + "Outras" (2 ou mais).
    const keep = items.length <= MAX_SLICES ? items.length : MAX_SLICES - 1;
    slices = items.slice(0, keep).map((x, i) => ({ ...x, color: CAMPAIGN_COLORS[i] }));
    const rest = items.slice(keep);
    if (rest.length > 0) {
      slices.push({
        key: "outras",
        label: `Outras (${rest.length})`,
        platform: null,
        color: OTHERS_COLOR,
        value: rest.reduce((sum, x) => sum + x.value, 0),
      });
    }
  }

  const total = slices.reduce((sum, s) => sum + s.value, 0);
  if (slices.length === 0 || total <= 0) {
    return { ok: false, note: "Sem valores no período para esta visão.", kind: "no-data" };
  }
  return { ok: true, slices, total, currency };
}
