"use client";

import { useState } from "react";
import { Card } from "@/components/ui";
import { PlatformLogo } from "@/components/platform-logo";
import { PERIODS, PERIOD_LABEL, type Period } from "@/lib/ads/types";
import { fmtCurrency, fmtNumber, fmtPercent, fmtDecimal, fmtRelative } from "@/lib/format";
import type { SalesBlock } from "@/lib/sales-service";

/**
 * Vendas da Shopify cruzadas com as campanhas (por UTM). A receita "real"
 * vem da loja; a coluna "Plataforma" mostra o que o Meta/Google atribuem.
 */
export function SalesDashboard({ block }: { block: SalesBlock }) {
  const [period, setPeriod] = useState<Period>("last_30d");
  const view = block.periods[period];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-xs text-ink-400">
          <PlatformLogo platform="shopify" size={14} />
          {block.shopDomain}
          {block.collectedAt ? ` · atualizado ${fmtRelative(block.collectedAt)}` : ""}
        </p>
        <div className="flex flex-wrap gap-1">
          {PERIODS.map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                p === period ? "bg-brand-500 text-white" : "text-ink-500 hover:bg-ink-100"
              }`}
            >
              {PERIOD_LABEL[p]}
            </button>
          ))}
        </div>
      </div>

      {block.error && (
        <div className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
          Última coleta falhou: {block.error}
          {view ? " Mostrando o dado anterior." : ""}
        </div>
      )}

      {!view ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            Sem dados de vendas para este período. Use “Sincronizar” nas integrações do cliente.
          </p>
        </Card>
      ) : (
        <PeriodView view={view} />
      )}
    </div>
  );
}

function PeriodView({ view }: { view: NonNullable<SalesBlock["periods"][Period]> }) {
  const cur = view.currency;
  const trackedShare = view.revenue > 0 ? view.trackedRevenue / view.revenue : 0;
  const matchedShare = view.revenue > 0 ? view.matchedRevenue / view.revenue : 0;

  const tiles = [
    { label: "Receita (Shopify)", value: fmtCurrency(view.revenue, cur), accent: true },
    { label: "Pedidos pagos", value: fmtNumber(view.orders) },
    { label: "Ticket médio", value: fmtCurrency(view.aov, cur) },
    {
      label: "Investimento em anúncios",
      value: view.adSpend === null ? "—" : fmtCurrency(view.adSpend, cur),
    },
    {
      label: "ROAS real",
      value: view.roas === null ? "—" : `${fmtDecimal(view.roas, 2)}x`,
      accent: true,
    },
    {
      label: "Custo por pedido",
      value: view.costPerOrder === null ? "—" : fmtCurrency(view.costPerOrder, cur),
    },
    { label: "Receita com UTM", value: fmtPercent(trackedShare, 0) },
    { label: "Ligada a campanhas", value: fmtPercent(matchedShare, 0) },
  ];

  return (
    <div className="space-y-4">
      {view.currencyMismatch && (
        <div className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
          A moeda dos anúncios é diferente da moeda da loja ({cur}): ROAS e custo por pedido não
          são calculados para evitar números errados.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label} className="p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-ink-400">{t.label}</p>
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

      {view.pendingOrders > 0 && (
        <p className="text-xs text-ink-500">
          Não contados: {fmtNumber(view.pendingOrders)} pedido(s) aguardando pagamento (
          {fmtCurrency(view.pendingRevenue, cur)}), cancelados, de teste e reembolsados.
        </p>
      )}

      <Card className="overflow-hidden p-0">
        <div className="border-b border-ink-100 px-5 py-3">
          <h3 className="text-sm font-semibold text-ink-700">Vendas por campanha</h3>
          <p className="text-xs text-ink-400">
            “Plataforma” é a receita que o Meta/Google atribuem; “Shopify” é a venda real ligada à
            campanha pelo utm_campaign.
          </p>
        </div>
        {view.campaigns.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-500">
            Nenhuma campanha de anúncio no período. Sincronize as integrações de anúncios.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-100 text-left text-xs uppercase tracking-wide text-ink-400">
                  <th className="px-5 py-2 font-medium">Campanha</th>
                  <th className="px-3 py-2 text-right font-medium">Invest.</th>
                  <th className="px-3 py-2 text-right font-medium">Receita plataforma</th>
                  <th className="px-3 py-2 text-right font-medium">
                    <span className="inline-flex items-center justify-end gap-1">
                      <PlatformLogo platform="shopify" size={11} />
                      Pedidos
                    </span>
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    <span className="inline-flex items-center justify-end gap-1">
                      <PlatformLogo platform="shopify" size={11} />
                      Receita
                    </span>
                  </th>
                  <th className="px-3 py-2 text-right font-medium">ROAS real</th>
                  <th className="px-5 py-2 text-right font-medium">Custo/pedido</th>
                </tr>
              </thead>
              <tbody>
                {view.campaigns.map((c) => (
                  <tr
                    key={`${c.platform}:${c.campaignId}`}
                    className="border-b border-ink-50 last:border-0"
                  >
                    <td className="px-5 py-2.5">
                      <span className="inline-flex items-center gap-2">
                        <PlatformLogo platform={c.platform} size={14} className="shrink-0" />
                        <span className="font-medium text-ink-800">{c.campaignName}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmtCurrency(c.spend, cur)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-ink-500">
                      {fmtCurrency(c.adRevenue, cur)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{fmtNumber(c.orders)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {fmtCurrency(c.revenue, cur)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {c.roas > 0 ? `${fmtDecimal(c.roas, 2)}x` : "—"}
                    </td>
                    <td className="px-5 py-2.5 text-right tabular-nums">
                      {c.cpa > 0 ? fmtCurrency(c.cpa, cur) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {view.unmatched.length > 0 && (
        <Card className="p-5">
          <h3 className="text-sm font-semibold text-ink-700">UTMs sem campanha correspondente</h3>
          <p className="mb-3 text-xs text-ink-400">
            Vendas que chegaram com UTM, mas o utm_campaign não bate com o ID nem com o nome de
            nenhuma campanha. Ajuste o padrão de UTM dos anúncios (ex: utm_campaign=
            {"{{campaign.id}}"} na Meta, {"{campaignid}"} no Google).
          </p>
          <ul className="divide-y divide-ink-100 text-sm">
            {view.unmatched.map((u) => (
              <li
                key={`${u.source}|${u.campaign}`}
                className="flex items-center justify-between gap-3 py-1.5"
              >
                <span className="min-w-0 truncate text-ink-700">
                  {u.source || "(sem source)"} / {u.campaign || "(sem campaign)"}
                </span>
                <span className="shrink-0 tabular-nums text-ink-500">
                  {fmtNumber(u.orders)} pedido(s) · {fmtCurrency(u.revenue, cur)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
