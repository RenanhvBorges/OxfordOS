"use client";

import { useState } from "react";
import { Card } from "@/components/ui";
import {
  computeKpis,
  PERIODS,
  PERIOD_LABEL,
  type MetricsPayload,
  type Period,
} from "@/lib/ads/types";
import {
  fmtCurrency,
  fmtNumber,
  fmtPercent,
  fmtDecimal,
  fmtRelative,
} from "@/lib/format";

export interface PlatformBlock {
  platform: "meta_ads" | "google_ads";
  label: string;
  collectedAt: string | null;
  error: string | null;
  periods: Partial<Record<Period, MetricsPayload>>;
}

const PERIOD_TABS: { key: Period; label: string }[] = PERIODS.map((key) => ({
  key,
  label: PERIOD_LABEL[key],
}));

export function PerformanceDashboard({
  blocks,
  audience = "interno",
}: {
  blocks: PlatformBlock[];
  /** No portal o cliente não vê o detalhe técnico de falhas de coleta. */
  audience?: "interno" | "cliente";
}) {
  const [platformIdx, setPlatformIdx] = useState(0);
  const [period, setPeriod] = useState<Period>("last_30d");

  if (blocks.length === 0) {
    return (
      <Card className="p-10 text-center">
        <p className="text-sm text-ink-500">
          Nenhuma integração de anúncios configurada ainda.
        </p>
      </Card>
    );
  }

  const block = blocks[Math.min(platformIdx, blocks.length - 1)];
  const payload = block.periods[period];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Plataformas */}
        <div className="flex gap-1">
          {blocks.map((b, i) => (
            <button
              key={b.platform}
              onClick={() => setPlatformIdx(i)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                i === platformIdx
                  ? "bg-brand-50 text-brand-700"
                  : "text-ink-500 hover:bg-ink-100"
              }`}
            >
              {b.label}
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
        </div>
      </div>

      {block.error && audience === "interno" && (
        <div className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
          Última coleta falhou: {block.error}
          {payload ? " Mostrando o dado anterior." : ""}
        </div>
      )}

      {!payload ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            {audience === "interno"
              ? "Sem dados coletados ainda para este período. Use “Sincronizar” nas integrações do cliente."
              : "Os dados deste período ainda estão sendo coletados. Volte em alguns minutos."}
          </p>
        </Card>
      ) : (
        <PayloadView
          payload={payload}
          collectedAt={block.collectedAt}
        />
      )}
    </div>
  );
}

function PayloadView({
  payload,
  collectedAt,
}: {
  payload: MetricsPayload;
  collectedAt: string | null;
}) {
  const k = computeKpis(payload.totals);
  const cur = payload.currency;

  const t = payload.totals;
  const tiles = [
    { label: "Investimento", value: fmtCurrency(k.spend, cur), accent: true },
    { label: "Resultados", value: fmtNumber(k.conversions) },
    { label: "Custo por resultado", value: fmtCurrency(k.cpa, cur) },
    { label: "ROAS", value: `${fmtDecimal(k.roas, 2)}x`, accent: true },
    { label: "Impressões", value: fmtNumber(k.impressions) },
    { label: "Cliques", value: fmtNumber(k.clicks) },
    { label: "CTR", value: fmtPercent(k.ctr) },
    { label: "CPC", value: fmtCurrency(k.cpc, cur) },
  ];
  // Detalhe do resultado (Meta): cada tipo com o seu custo unitário.
  const breakdown = [
    { label: "Leads", count: t.leads ?? 0, costLabel: "CPL" },
    { label: "Compras", count: t.purchases ?? 0, costLabel: "CPA" },
    { label: "Conversas iniciadas", count: t.messages ?? 0, costLabel: "Custo/conversa" },
  ].filter((b) => b.count > 0);
  const showBreakdown = breakdown.length > 0;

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

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3">
          <h3 className="text-sm font-semibold text-ink-700">Por campanha</h3>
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
                      key={c.campaignId}
                      className="border-b border-ink-50 last:border-0"
                    >
                      <td className="px-5 py-2.5 font-medium text-ink-800">
                        {c.campaignName}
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
