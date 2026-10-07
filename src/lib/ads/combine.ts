import {
  PERIOD_KEYS,
  addMaps,
  fillDailyGaps,
  type CampaignMetrics,
  type DailyPoint,
  type MetricTotals,
  type MetricsPayload,
  type PeriodKey,
} from "./types";

/** Bloco de uma plataforma (o que o dashboard recebe do servidor). */
export interface BlockLike {
  platform: string;
  label: string;
  collectedAt: string | null;
  error: string | null;
  periods: Partial<Record<PeriodKey, MetricsPayload>>;
}

const FIELDS = [
  "spend",
  "impressions",
  "clicks",
  "conversions",
  "revenue",
  "leads",
  "purchases",
  "messages",
] as const;

type NumericTotals = Required<Omit<MetricTotals, "events" | "eventValues">>;

export function zeroTotals(): NumericTotals {
  return { spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0, leads: 0, purchases: 0, messages: 0 };
}

/**
 * Soma totais campo a campo (campos opcionais ausentes valem 0). Os eventos
 * são somados chave a chave: os padronizados ("std.*") somam entre
 * plataformas; os brutos já têm a plataforma na chave.
 */
export function sumTotals(items: MetricTotals[]): MetricTotals {
  const out: MetricTotals = zeroTotals();
  for (const t of items) {
    for (const f of FIELDS) out[f] = (out[f] ?? 0) + (t[f] ?? 0);
    out.events = addMaps(out.events, t.events);
    out.eventValues = addMaps(out.eventValues, t.eventValues);
  }
  return out;
}

/**
 * Une os payloads de várias plataformas num só ("Geral"): totais somados,
 * campanhas de todas (marcadas com a plataforma) e série diária somada por dia.
 * Os KPIs derivados (ROAS, CPA, CTR…) são recalculados sobre os totais somados,
 * nunca médias de médias. Quem chama garante moeda única.
 */
export function combinePayloads(
  parts: { platform: string; payload: MetricsPayload }[],
): MetricsPayload {
  const totals = sumTotals(parts.map((p) => p.payload.totals));

  const campaigns: CampaignMetrics[] = parts
    .flatMap((p) => p.payload.campaigns.map((c) => ({ ...c, platform: p.platform })))
    .sort((a, b) => b.spend - a.spend);

  // Série diária: só existe se TODAS as plataformas têm (senão a soma mentiria).
  let daily: DailyPoint[] | undefined;
  let dailyError: string | undefined;
  if (parts.every((p) => p.payload.daily)) {
    const byDate = new Map<string, DailyPoint>();
    for (const p of parts) {
      for (const d of p.payload.daily!) {
        const cur = byDate.get(d.date);
        byDate.set(d.date, { ...sumTotals(cur ? [cur, d] : [d]), date: d.date });
      }
    }
    daily = fillDailyGaps([...byDate.values()]);
  } else {
    dailyError = parts.find((p) => p.payload.dailyError)?.payload.dailyError;
  }

  return {
    currency: parts[0].payload.currency,
    totals,
    campaigns,
    daily,
    dailyError,
    eventLabels: Object.assign({}, ...parts.map((p) => p.payload.eventLabels ?? {})),
    eventsError: parts.find((p) => p.payload.eventsError)?.payload.eventsError,
    source: parts.every((p) => p.payload.source === "live") ? "live" : "sample",
  };
}

/** Todas as plataformas na mesma moeda? (só então dá para somar/comparar) */
export function sameCurrency(blocks: BlockLike[]): boolean {
  const currencies = new Set<string>();
  for (const b of blocks) {
    for (const period of PERIOD_KEYS) {
      const cur = b.periods[period]?.currency;
      if (cur) currencies.add(cur);
    }
  }
  return currencies.size <= 1;
}

/**
 * Bloco "Geral": une as plataformas por período. Um período só entra se TODAS
 * as plataformas têm dado dele (soma parcial enganaria). Nulo se há menos de 2
 * plataformas ou moedas diferentes.
 */
export function combineBlocks(blocks: BlockLike[]): BlockLike | null {
  if (blocks.length < 2 || !sameCurrency(blocks)) return null;

  const periods: BlockLike["periods"] = {};
  for (const period of PERIOD_KEYS) {
    const parts = blocks.map((b) => ({ platform: b.platform, payload: b.periods[period] }));
    if (parts.every((p) => p.payload)) {
      periods[period] = combinePayloads(
        parts.map((p) => ({ platform: p.platform, payload: p.payload! })),
      );
    }
  }

  const stamps = blocks.map((b) => b.collectedAt).filter((x): x is string => Boolean(x));
  const errors = blocks.filter((b) => b.error).map((b) => `${b.label}: ${b.error}`);
  return {
    platform: "geral",
    label: "Geral",
    // O mais antigo: o "atualizado em" do conjunto não pode ser mais novo que a parte mais velha.
    collectedAt: stamps.length ? stamps.sort()[0] : null,
    error: errors.length ? errors.join(" · ") : null,
    periods,
  };
}

/**
 * Versão dos blocos para o NAVEGADOR DO CLIENTE (portal): remove as mensagens
 * de erro das integrações. Elas são internas (token expirado, conta sem
 * acesso…) e, mesmo escondidas na tela, iriam junto nos dados da página.
 */
export function redactForClient(blocks: BlockLike[]): BlockLike[] {
  return blocks.map((b) => ({
    ...b,
    error: null,
    periods: Object.fromEntries(
      Object.entries(b.periods).map(([period, payload]) => [
        period,
        payload ? { ...payload, dailyError: undefined, eventsError: undefined } : payload,
      ]),
    ) as BlockLike["periods"],
  }));
}
