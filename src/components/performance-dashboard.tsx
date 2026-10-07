"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { Card } from "@/components/ui";
import { PlatformLogo } from "@/components/platform-logo";
import { KpiChartCard } from "@/components/kpi-chart";
import {
  DEFAULT_KPIS,
  buildKpiCatalog,
  kpiValue,
  type ChartSpec,
  type CustomMetricDef,
  type KpiCatalog,
  type KpiDef,
  type KpiKey,
} from "@/lib/ads/kpis";
import { collectEventLabels, eventsWithData } from "@/lib/ads/events";
import { combineBlocks, type BlockLike } from "@/lib/ads/combine";
import {
  computeKpis,
  PERIODS,
  PERIOD_LABEL,
  validateRange,
  type DateRange,
  type MetricsPayload,
  type PeriodKey,
} from "@/lib/ads/types";
import {
  fmtCurrency,
  fmtNumber,
  fmtPercent,
  fmtDecimal,
  fmtRelative,
} from "@/lib/format";

export type PlatformBlock = BlockLike;

const PERIOD_TABS: { key: PeriodKey; label: string }[] = PERIODS.map((key) => ({
  key,
  label: PERIOD_LABEL[key],
}));

export type CustomRangeLoader = (
  range: DateRange,
) => Promise<{ ok: boolean; error?: string; blocks?: PlatformBlock[] }>;

const fmtDayBR = (d: string) => d.split("-").reverse().join("/");

/** Hoje no fuso de Brasília (yyyy-MM-dd), para limitar o seletor de datas. */
function todayBR(): string {
  return new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
}

export function PerformanceDashboard({
  blocks,
  audience = "interno",
  kpis,
  charts,
  loadCustom,
  customMetrics,
}: {
  blocks: PlatformBlock[];
  /** No portal o cliente não vê o detalhe técnico de falhas de coleta. */
  audience?: "interno" | "cliente";
  /** KPIs definidos pelo PM. Ausente = conjunto padrão. */
  kpis?: KpiKey[];
  /** Gráficos configurados (só no painel interno). Ausente = sem gráficos. */
  charts?: ChartSpec[];
  /** Busca um intervalo de datas personalizado. Ausente = só períodos padrão. */
  loadCustom?: CustomRangeLoader;
  /** Métricas personalizadas (fórmulas) disponíveis. */
  customMetrics?: CustomMetricDef[];
}) {
  const [tabKey, setTabKey] = useState<string | null>(null);
  const [period, setPeriod] = useState<PeriodKey>("last_30d");

  // Intervalo personalizado: buscado direto nas APIs ao aplicar.
  const [range, setRange] = useState<DateRange>(() => {
    const until = todayBR();
    return { since: new Date(Date.parse(`${until}T12:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10), until };
  });
  const [customBlocks, setCustomBlocks] = useState<PlatformBlock[] | null>(null);
  const [appliedRange, setAppliedRange] = useState<DateRange | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();

  function applyCustom() {
    if (!loadCustom) return;
    const invalid = validateRange(range, todayBR());
    if (invalid) {
      setCustomError(invalid);
      return;
    }
    setCustomError(null);
    startLoading(async () => {
      const res = await loadCustom(range);
      if (!res.ok || !res.blocks) {
        setCustomError(res.error ?? "Não foi possível carregar o período.");
        return;
      }
      setCustomBlocks(res.blocks);
      setAppliedRange(range);
      setPeriod("custom");
    });
  }

  // Blocos da visão ativa: os coletados, ou os do intervalo personalizado.
  const activeBlocks = useMemo(
    () => (period === "custom" ? (customBlocks ?? []) : blocks),
    [period, customBlocks, blocks],
  );
  // Aba "Geral" (todas as plataformas somadas), igual para PM e cliente.
  const combined = useMemo(() => combineBlocks(activeBlocks), [activeBlocks]);
  const tabs = combined ? [combined, ...activeBlocks] : activeBlocks;

  // Catálogo de KPIs: nomes dos eventos vêm dos próprios dados.
  const payloads = useMemo(
    () => activeBlocks.flatMap((b) => Object.values(b.periods)),
    [activeBlocks],
  );
  const catalog = useMemo(
    () => buildKpiCatalog({ custom: customMetrics, eventLabels: collectEventLabels(payloads) }),
    [customMetrics, payloads],
  );
  const chartEvents = useMemo(() => eventsWithData(payloads), [payloads]);

  if (blocks.length === 0) {
    return (
      <Card className="p-10 text-center">
        <p className="text-sm text-ink-500">
          Nenhuma integração de anúncios configurada ainda.
        </p>
      </Card>
    );
  }

  const block = tabs.find((t) => t.platform === tabKey) ?? tabs[0];
  const payload = block.periods[period];

  const chartsNode =
    charts && charts.length > 0 ? (
      <section className="space-y-2">
        <p className="text-xs text-ink-500">
          Cada gráfico tem a sua visão (geral, plataforma ou comparação) e o seu
          KPI — dá para trocar na hora. O período segue o filtro acima.
        </p>
        <div className="grid gap-3 lg:grid-cols-2">
          {charts.map((spec, i) => (
            <KpiChartCard
              key={`${i}-${JSON.stringify(spec)}`}
              blocks={activeBlocks}
              period={period}
              initial={spec}
              audience={audience}
              catalog={catalog}
              events={chartEvents}
            />
          ))}
        </div>
      </section>
    ) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Plataformas */}
        <div className="flex flex-wrap gap-1">
          {tabs.map((b) => (
            <button
              key={b.platform}
              onClick={() => setTabKey(b.platform)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                b.platform === block.platform
                  ? "bg-brand-50 text-brand-700"
                  : "text-ink-500 hover:bg-ink-100"
              }`}
            >
              <span className="flex items-center gap-2">
                {b.platform === "geral" ? (
                  <span className="flex items-center gap-1">
                    {activeBlocks.map((x) => (
                      <PlatformLogo key={x.platform} platform={x.platform} size={14} />
                    ))}
                  </span>
                ) : (
                  <PlatformLogo platform={b.platform} size={16} />
                )}
                {b.label}
              </span>
            </button>
          ))}
        </div>
        {/* Períodos */}
        <div className="flex flex-wrap gap-1">
          {PERIOD_TABS.map((p) => (
            <button
              key={p.key}
              onClick={() => setPeriod(p.key)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                p.key === period
                  ? "bg-brand-500 text-white"
                  : "text-ink-500 hover:bg-ink-100"
              }`}
            >
              {p.label}
            </button>
          ))}
          {loadCustom && (
            <button
              onClick={() => (customBlocks ? setPeriod("custom") : undefined)}
              disabled={!customBlocks}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                period === "custom"
                  ? "bg-brand-500 text-white"
                  : "text-ink-500 hover:bg-ink-100 disabled:opacity-60 disabled:hover:bg-transparent"
              }`}
              title="Escolha as datas abaixo e clique em Aplicar"
            >
              {appliedRange
                ? `${fmtDayBR(appliedRange.since)} – ${fmtDayBR(appliedRange.until)}`
                : "Personalizado"}
            </button>
          )}
        </div>
      </div>

      {loadCustom && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-ink-100 bg-white p-3">
          <label className="text-xs text-ink-500">
            De
            <input
              type="date"
              value={range.since}
              max={range.until}
              onChange={(e) => setRange({ ...range, since: e.target.value })}
              className="mt-0.5 block h-9 rounded-lg border border-ink-200 bg-white px-2.5 text-sm text-ink-800"
            />
          </label>
          <label className="text-xs text-ink-500">
            Até
            <input
              type="date"
              value={range.until}
              min={range.since}
              max={todayBR()}
              onChange={(e) => setRange({ ...range, until: e.target.value })}
              className="mt-0.5 block h-9 rounded-lg border border-ink-200 bg-white px-2.5 text-sm text-ink-800"
            />
          </label>
          <button
            onClick={applyCustom}
            disabled={loading}
            className="h-9 rounded-lg bg-brand-500 px-3 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-60"
          >
            {loading ? "Buscando…" : "Aplicar"}
          </button>
          <p className="text-xs text-ink-400">
            Datas personalizadas são buscadas direto nas plataformas (pode levar
            alguns segundos).
          </p>
          {customError && <p className="w-full text-sm text-danger">{customError}</p>}
        </div>
      )}

      {block.error && audience === "interno" && (
        <div className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
          Última coleta falhou: {block.error}
          {payload ? " Mostrando o dado anterior." : ""}
        </div>
      )}

      {payload?.eventsError && audience === "interno" && (
        <div className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
          Eventos de conversão não coletados nesta atualização: {payload.eventsError}
        </div>
      )}

      {!payload ? (
        <>
          <Card className="p-10 text-center">
            <p className="text-sm text-ink-500">
              {audience === "interno"
                ? "Sem dados coletados ainda para este período. Use “Sincronizar” nas integrações do cliente."
                : "Os dados deste período ainda estão sendo coletados. Volte em alguns minutos."}
            </p>
          </Card>
          {chartsNode}
        </>
      ) : (
        <PayloadView
          payload={payload}
          collectedAt={block.collectedAt}
          platform={block.platform}
          platformLabel={block.label}
          kpis={kpis}
          catalog={catalog}
          chartsSlot={chartsNode}
        />
      )}
    </div>
  );
}

function formatKpi(def: KpiDef, v: number | null, cur: string): string {
  if (v === null) return "—";
  switch (def.format) {
    case "currency":
      return fmtCurrency(v, cur);
    case "percent":
      return fmtPercent(v);
    case "ratio":
      return `${fmtDecimal(v, 2)}x`;
    default:
      return fmtNumber(v);
  }
}

const ACCENT_KPIS = new Set<string>(["spend", "roas"]);

function PayloadView({
  payload,
  collectedAt,
  platform,
  platformLabel,
  kpis,
  catalog,
  chartsSlot,
}: {
  payload: MetricsPayload;
  collectedAt: string | null;
  platform: string;
  platformLabel: string;
  kpis?: KpiKey[];
  catalog: KpiCatalog;
  chartsSlot?: ReactNode;
}) {
  const k = computeKpis(payload.totals);
  const cur = payload.currency;

  const t = payload.totals;
  const tiles = (kpis ?? DEFAULT_KPIS)
    .map((key) => catalog.get(key))
    .filter((def): def is KpiDef => Boolean(def))
    .map((def) => ({
      label: def.label,
      value: formatKpi(def, kpiValue(def.key, t, platform, catalog), cur),
      accent: ACCENT_KPIS.has(def.key),
    }));
  // Detalhe do resultado (Meta): cada tipo com o seu custo unitário.
  const breakdown = [
    { label: "Leads", count: t.leads ?? 0, costLabel: "CPL" },
    { label: "Compras", count: t.purchases ?? 0, costLabel: "CPA" },
    { label: "Conversas iniciadas", count: t.messages ?? 0, costLabel: "Custo/conversa" },
  ].filter((b) => b.count > 0);
  // Com KPIs personalizados pelo PM o detalhe vira KPI do catálogo (sem duplicar).
  const showBreakdown = !kpis && breakdown.length > 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label} className="p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-ink-400">
              {t.label}
            </p>
            <p
              className={`mt-1 font-display text-2xl tabular-nums ${
                t.accent ? "text-accent-600" : "text-ink-900"
              }`}
            >
              {t.value}
            </p>
          </Card>
        ))}
      </div>

      {showBreakdown && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {breakdown.map((b) => (
            <Card key={b.label} className="p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-400">
                {b.label}
              </p>
              <p className="mt-1 font-display text-2xl tabular-nums text-ink-900">
                {fmtNumber(b.count)}
              </p>
              <p className="text-xs text-ink-500">
                {b.costLabel}: {fmtCurrency(k.spend / b.count, cur)}
              </p>
            </Card>
          ))}
        </div>
      )}

      {chartsSlot}

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-700">
            {platform === "geral" ? (
              <span className="flex items-center gap-1">
                <PlatformLogo platform="meta_ads" size={14} />
                <PlatformLogo platform="google_ads" size={14} />
              </span>
            ) : (
              <PlatformLogo platform={platform} size={16} />
            )}
            Campanhas · {platform === "geral" ? "todas as plataformas" : platformLabel}
          </h3>
          {collectedAt && (
            <span className="text-xs text-ink-400">
              Atualizado {fmtRelative(collectedAt)}
            </span>
          )}
        </div>
        {payload.campaigns.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-500">
            Nenhuma campanha no período.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-100 text-left text-xs uppercase tracking-wide text-ink-400">
                  <th className="px-5 py-2 font-medium">Campanha</th>
                  <th className="px-3 py-2 text-right font-medium">Invest.</th>
                  <th className="px-3 py-2 text-right font-medium">Result.</th>
                  <th className="px-3 py-2 text-right font-medium">Custo/res.</th>
                  <th className="px-3 py-2 text-right font-medium">CTR</th>
                  <th className="px-5 py-2 text-right font-medium">ROAS</th>
                </tr>
              </thead>
              <tbody>
                {payload.campaigns.map((c) => {
                  const ck = computeKpis({
                    spend: c.spend,
                    impressions: c.impressions,
                    clicks: c.clicks,
                    conversions: c.conversions,
                    revenue: c.revenue,
                  });
                  return (
                    <tr
                      key={`${c.platform ?? platform}-${c.campaignId || c.campaignName}`}
                      className="border-b border-ink-50 last:border-0"
                    >
                      <td className="px-5 py-2.5 font-medium text-ink-800">
                        <span className="flex items-center gap-2">
                          <PlatformLogo platform={c.platform ?? platform} size={14} className="shrink-0" />
                          <span className="truncate">{c.campaignName}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {fmtCurrency(c.spend, cur)}
                      </td>
                      <td
                        className="px-3 py-2.5 text-right tabular-nums"
                        title={
                          showBreakdown
                            ? `Leads ${c.leads ?? 0} · Compras ${c.purchases ?? 0} · Conversas ${c.messages ?? 0}`
                            : undefined
                        }
                      >
                        {fmtNumber(c.conversions)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {fmtCurrency(ck.cpa, cur)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {fmtPercent(ck.ctr)}
                      </td>
                      <td className="px-5 py-2.5 text-right tabular-nums">
                        {fmtDecimal(ck.roas, 2)}x
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
