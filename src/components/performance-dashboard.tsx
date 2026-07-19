"use client";

import { useState } from "react";
import { Card, Badge } from "@/components/ui";
import { computeKpis, type MetricsPayload, type Period } from "@/lib/ads/types";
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

const PERIOD_TABS: { key: Period; label: string }[] = [
  { key: "last_7d", label: "7 dias" },
  { key: "last_30d", label: "30 dias" },
];

export function PerformanceDashboard({
  blocks,
}: {
  blocks: PlatformBlock[];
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
        <div className="flex gap-1">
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

      {block.error && (
        <div className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
          Última coleta falhou ({block.error}). Mostrando o dado anterior.
        </div>
      )}

      {!payload ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            Sem dados coletados ainda para este período. Rode um sync.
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

  const tiles = [
    { label: "Investimento", value: fmtCurrency(k.spend, cur), accent: true },
    { label: "Conversões", value: fmtNumber(k.conversions) },
    { label: "CPA / CPL", value: fmtCurrency(k.cpa, cur) },
    { label: "ROAS", value: `${fmtDecimal(k.roas, 2)}x`, accent: true },
    { label: "Impressões", value: fmtNumber(k.impressions) },
    { label: "Cliques", value: fmtNumber(k.clicks) },
    { label: "CTR", value: fmtPercent(k.ctr) },
    { label: "CPC", value: fmtCurrency(k.cpc, cur) },
  ];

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
                  <th className="px-3 py-2 text-right font-medium">Conv.</th>
                  <th className="px-3 py-2 text-right font-medium">CPA</th>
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
                      <td className="px-3 py-2.5 text-right tabular-nums">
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
