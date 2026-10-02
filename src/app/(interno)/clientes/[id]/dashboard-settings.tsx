"use client";

import { useState, useTransition } from "react";
import { Button, Card } from "@/components/ui";
import {
  KPI_LIST,
  KPI_BY_KEY,
  DEFAULT_KPIS,
  DEFAULT_CHARTS,
  MAX_KPIS,
  MAX_CHARTS,
  CHART_TYPES,
  CHART_TYPE_LABEL,
  isAdditiveKpi,
  type ChartSpec,
  type ChartType,
  type ChartScope,
  type DonutDimension,
  type KpiKey,
} from "@/lib/ads/kpis";
import { saveDashboardConfigAction } from "../actions";

/** Lista ordenável de KPIs escolhidos + chips dos disponíveis. */
function KpiPicker({
  title,
  hint,
  selected,
  onChange,
  max,
}: {
  title: string;
  hint: string;
  selected: KpiKey[];
  onChange: (next: KpiKey[]) => void;
  max: number;
}) {
  const available = KPI_LIST.filter((k) => !selected.includes(k.key));
  const move = (i: number, d: -1 | 1) => {
    const next = [...selected];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const iconBtn =
    "flex h-7 w-7 items-center justify-center rounded-md text-ink-500 hover:bg-ink-100 hover:text-ink-900 disabled:opacity-30 disabled:hover:bg-transparent";

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink-800">{title}</h3>
        <span className="text-xs text-ink-400">
          {selected.length}/{max} · {hint}
        </span>
      </div>

      {selected.length === 0 ? (
        <p className="rounded-lg border border-dashed border-ink-200 px-3 py-4 text-center text-xs text-ink-400">
          Nenhum selecionado.
        </p>
      ) : (
        <ol className="space-y-1">
          {selected.map((key, i) => (
            <li
              key={key}
              className="flex items-center gap-1 rounded-lg border border-ink-100 bg-white px-2 py-1"
            >
              <span className="w-5 text-center text-xs text-ink-400 tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-ink-800">
                {KPI_BY_KEY[key].label}
              </span>
              <button type="button" className={iconBtn} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Subir ${KPI_BY_KEY[key].label}`}>
                ↑
              </button>
              <button type="button" className={iconBtn} onClick={() => move(i, 1)} disabled={i === selected.length - 1} aria-label={`Descer ${KPI_BY_KEY[key].label}`}>
                ↓
              </button>
              <button type="button" className={iconBtn} onClick={() => onChange(selected.filter((k) => k !== key))} aria-label={`Remover ${KPI_BY_KEY[key].label}`}>
                ✕
              </button>
            </li>
          ))}
        </ol>
      )}

      {available.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {available.map((k) => (
            <button
              key={k.key}
              type="button"
              disabled={selected.length >= max}
              onClick={() => onChange([...selected, k.key])}
              title={"breakdown" in k && k.breakdown ? "Disponível só para Meta Ads" : undefined}
              className="rounded-full border border-ink-200 bg-white px-2.5 py-1 text-xs text-ink-700 transition-colors hover:border-brand-500 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              + {k.short}
              {"breakdown" in k && k.breakdown ? " (Meta)" : ""}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const SCOPE_LABEL: Record<ChartScope, string> = {
  geral: "Todas as plataformas (geral)",
  comparar: "Comparar plataformas",
  meta_ads: "Meta Ads",
  google_ads: "Google Ads",
};

const iconBtn =
  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-500 hover:bg-ink-100 hover:text-ink-900 disabled:opacity-30 disabled:hover:bg-transparent";
const selCls =
  "h-8 min-w-0 rounded-lg border border-ink-200 bg-white px-2 text-xs text-ink-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

/** Lista de gráficos: cada um com KPI, tipo e visão (até MAX_CHARTS). */
function ChartEditor({
  charts,
  onChange,
}: {
  charts: ChartSpec[];
  onChange: (next: ChartSpec[]) => void;
}) {
  const update = (i: number, patch: Partial<ChartSpec>) =>
    onChange(
      charts.map((c, k) => {
        if (k !== i) return c;
        const next = { ...c, ...patch };
        // Rosca só com valores que se somam.
        if (next.type === "donut" && !isAdditiveKpi(next.kpi)) next.kpi = "spend";
        return next;
      }),
    );
  const move = (i: number, d: -1 | 1) => {
    const next = [...charts];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink-800">Gráficos</h3>
        <span className="text-xs text-ink-400">
          {charts.length}/{MAX_CHARTS} · cada um com KPI, tipo e visão
        </span>
      </div>

      {charts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-ink-200 px-3 py-4 text-center text-xs text-ink-400">
          Nenhum gráfico.
        </p>
      ) : (
        <ol className="space-y-2">
          {charts.map((c, i) => {
            const donut = c.type === "donut";
            const kpis = KPI_LIST.filter((k) => !donut || ("additive" in k && k.additive));
            return (
              <li key={i} className="rounded-lg border border-ink-100 bg-white p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-5 text-center text-xs tabular-nums text-ink-400">{i + 1}</span>
                  <select aria-label={`KPI do gráfico ${i + 1}`} value={c.kpi} onChange={(e) => update(i, { kpi: e.target.value as KpiKey })} className={`${selCls} flex-1`}>
                    {kpis.map((k) => (
                      <option key={k.key} value={k.key}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                  <select aria-label={`Tipo do gráfico ${i + 1}`} value={c.type} onChange={(e) => update(i, { type: e.target.value as ChartType })} className={selCls}>
                    {CHART_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {CHART_TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={iconBtn} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Subir gráfico ${i + 1}`}>↑</button>
                  <button type="button" className={iconBtn} onClick={() => move(i, 1)} disabled={i === charts.length - 1} aria-label={`Descer gráfico ${i + 1}`}>↓</button>
                  <button type="button" className={iconBtn} onClick={() => onChange(charts.filter((_, k) => k !== i))} aria-label={`Remover gráfico ${i + 1}`}>✕</button>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-6">
                  {donut && (
                    <select aria-label={`Dividir gráfico ${i + 1} por`} value={c.by} onChange={(e) => update(i, { by: e.target.value as DonutDimension })} className={selCls}>
                      <option value="campaign">Por campanha</option>
                      <option value="platform">Por plataforma</option>
                    </select>
                  )}
                  {!(donut && c.by === "platform") && (
                    <select aria-label={`Visão do gráfico ${i + 1}`} value={c.scope} onChange={(e) => update(i, { scope: e.target.value as ChartScope })} className={selCls}>
                      {(Object.keys(SCOPE_LABEL) as ChartScope[])
                        .filter((s) => !(donut && s === "comparar"))
                        .map((s) => (
                          <option key={s} value={s}>
                            {SCOPE_LABEL[s]}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <button
        type="button"
        disabled={charts.length >= MAX_CHARTS}
        onClick={() => onChange([...charts, { kpi: "spend", type: "line", scope: "geral", by: "campaign" }])}
        className="mt-3 rounded-full border border-ink-200 bg-white px-3 py-1.5 text-xs font-medium text-ink-700 transition-colors hover:border-brand-500 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40"
      >
        + Adicionar gráfico
      </button>
    </div>
  );
}

/**
 * Personalização do dashboard INTERNO do cliente (PM/Admin). Não afeta o
 * portal: o cliente sempre vê o conjunto padrão, para que PM e cliente
 * estejam olhando os mesmos números.
 */
export function DashboardSettings({
  clientId,
  initialKpis,
  initialCharts,
  isCustom,
}: {
  clientId: string;
  initialKpis: KpiKey[];
  initialCharts: ChartSpec[];
  isCustom: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [kpis, setKpis] = useState<KpiKey[]>(initialKpis);
  const [charts, setCharts] = useState<ChartSpec[]>(initialCharts);
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function save() {
    setMsg(null);
    startTransition(async () => {
      const res = await saveDashboardConfigAction(clientId, { kpis, charts });
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) setOpen(false);
    });
  }

  function reset() {
    setMsg(null);
    startTransition(async () => {
      const res = await saveDashboardConfigAction(clientId, null);
      setMsg({ ok: res.ok, text: res.error ?? res.message ?? "" });
      if (res.ok) {
        setKpis(DEFAULT_KPIS);
        setCharts(DEFAULT_CHARTS);
        setOpen(false);
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" onClick={() => setOpen((v) => !v)}>
          {open ? "Fechar personalização" : "Personalizar KPIs e gráficos"}
        </Button>
        {isCustom && !open && (
          <span className="text-xs text-ink-500">Dashboard personalizado para este cliente.</span>
        )}
        {msg && !open && (
          <span className={`text-xs ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</span>
        )}
      </div>

      {open && (
        <Card className="space-y-5 p-5">
          <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-ink-600">
            O portal do cliente espelha este dashboard: o cliente vê os mesmos
            KPIs, gráficos e abas assim que você salvar — assim você e o cliente
            sempre olham os mesmos números.
          </p>
          <div className="grid gap-6 md:grid-cols-2">
            <KpiPicker
              title="KPIs exibidos"
              hint="ordem de exibição"
              selected={kpis}
              onChange={setKpis}
              max={MAX_KPIS}
            />
            <ChartEditor charts={charts} onChange={setCharts} />
          </div>
          {msg && <p className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={save} disabled={pending || kpis.length === 0}>
              {pending ? "Salvando…" : "Salvar"}
            </Button>
            <Button size="sm" variant="ghost" onClick={reset} disabled={pending}>
              Restaurar padrão
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
