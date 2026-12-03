"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/ui";
import { PlatformLogo } from "@/components/platform-logo";
import { KpiDonut } from "@/components/kpi-donut";
import {
  BASE_CATALOG,
  KPI_LIST,
  CHART_TYPES,
  CHART_TYPE_LABEL,
  isAdditiveKpi,
  kpiOptionGroups,
  type ChartSpec,
  type ChartType,
  type ChartScope,
  type DonutDimension,
  type KpiCatalog,
  type KpiDef,
} from "@/lib/ads/kpis";
import type { EventOption } from "@/lib/ads/events";
import { buildTimeSeries, buildDonut, scopeOptions, type FailKind, type Series } from "@/lib/ads/chart-data";
import type { BlockLike } from "@/lib/ads/combine";
import type { PeriodKey } from "@/lib/ads/types";
import { fmtCurrency, fmtNumber, fmtPercent, fmtDecimal, fmtCompact } from "@/lib/format";

/**
 * Cartão de gráfico do dashboard interno. Cada cartão tem o seu KPI, tipo
 * (linha, barras, rosca) e visão (comparar plataformas ou uma plataforma
 * específica) — o período segue o filtro do dashboard. SVG puro, seguindo as
 * regras de dataviz: 2px nas linhas, marcadores ≥ 8px com anel, barras ≤ 24px
 * com topo arredondado, grade hairline, crosshair + tooltip, teclado, legenda
 * (2+ séries) e a mesma informação em tabela.
 */

const H = 220;
const M = { top: 18, right: 16, bottom: 28, left: 52 };
const BAR_MAX = 24;
const GAP = 2; // intervalo de superfície entre marcas encostadas

function niceStep(max: number, intervals = 4): number {
  const rough = max / intervals;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return step * mag;
}

function fmtValue(def: KpiDef, v: number, currency: string): string {
  switch (def.format) {
    case "currency":
      return fmtCurrency(v, currency);
    case "percent":
      return fmtPercent(v);
    case "ratio":
      return `${fmtDecimal(v, 2)}x`;
    default:
      return fmtNumber(v);
  }
}

/** Valor curto para o centro da rosca. */
function fmtCompactValue(def: KpiDef, v: number, currency: string): string {
  if (def.format === "currency") {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(v);
  }
  return fmtCompact(v);
}

function fmtTick(def: KpiDef, v: number, step: number): string {
  switch (def.format) {
    case "percent": {
      const s = step * 100;
      return fmtPercent(v, Number.isInteger(s) ? 0 : Number.isInteger(s * 10) ? 1 : 2);
    }
    case "ratio":
      return `${fmtDecimal(v, Number.isInteger(step) ? 0 : 1)}x`;
    default:
      if (Math.abs(v) >= 1000) return fmtCompact(v);
      return new Intl.NumberFormat("pt-BR", {
        maximumFractionDigits: Number.isInteger(step) ? 0 : 2,
      }).format(v);
  }
}

const fmtDayShort = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const fmtDayLong = (d: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${d}T12:00:00Z`));

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(Math.max(280, Math.floor(el.clientWidth)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

// ---------------------------------------------------------------------------
// Linha / barras (1 ou mais séries)
// ---------------------------------------------------------------------------

function SeriesChart({
  dates,
  series,
  def,
  currency,
  type,
  stacked,
  asTable,
}: {
  dates: string[];
  series: Series[];
  def: KpiDef;
  currency: string;
  type: "line" | "bar";
  stacked: boolean;
  asTable: boolean;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const n = dates.length;
  const S = series.length;
  const multi = S > 1;

  const totals = useMemo(
    () => dates.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)),
    [dates, series],
  );
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const max = stacked ? Math.max(0, ...totals) : all.length ? Math.max(...all) : 0;
  const min = all.length ? Math.min(...all) : 0;

  const step = max > 0 ? niceStep(max) : 1;
  const yMax = max > 0 ? Math.ceil(max / step) * step : 1;
  const ticks: number[] = [];
  for (let t = 0; t <= yMax + step / 1000; t += step) ticks.push(t);

  const plotW = width - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const baseY = M.top + plotH;
  const y = (v: number) => M.top + plotH - (v / yMax) * plotH;
  const band = plotW / n;
  const xAt = (i: number) =>
    type === "bar"
      ? M.left + band * (i + 0.5)
      : n === 1
        ? M.left + plotW / 2
        : M.left + (i * plotW) / (n - 1);

  // Barras: empilhadas (uma coluna por dia) ou agrupadas (uma por série).
  const groupW = stacked || !multi ? Math.min(BAR_MAX, band * 0.7) : Math.min(BAR_MAX * S, band * 0.8);
  const barW = stacked || !multi ? groupW : (groupW - GAP * (S - 1)) / S;

  const lastIdx = (() => {
    const v = series[0].values;
    for (let i = n - 1; i >= 0; i--) if (v[i] !== null) return i;
    return -1;
  })();
  const peakIdx = !multi && all.length ? series[0].values.findIndex((v) => v === max) : -1;
  const labelIdx = multi ? -1 : type === "line" ? lastIdx : peakIdx;

  const maxLabels = Math.max(2, Math.floor(plotW / 64));
  const xStep = Math.max(1, Math.ceil((n - 1) / (maxLabels - 1)));
  const xLabels: number[] = [];
  for (let i = 0; i < n; i += xStep) xLabels.push(i);

  function indexFromPointer(clientX: number, el: SVGSVGElement) {
    const x = clientX - el.getBoundingClientRect().left;
    if (type === "bar") return Math.min(n - 1, Math.max(0, Math.floor((x - M.left) / band)));
    if (n === 1) return 0;
    return Math.min(n - 1, Math.max(0, Math.round(((x - M.left) / plotW) * (n - 1))));
  }

  const fmt = (v: number | null) => (v === null ? "—" : fmtValue(def, v, currency));
  const summary = `${def.label} por dia, ${n} dias, de ${fmtDayShort(dates[0])} a ${fmtDayShort(dates[n - 1])}. ${
    multi ? `Séries: ${series.map((s) => s.label).join(", ")}. ` : ""
  }${all.length ? `Mínimo ${fmtValue(def, min, currency)}, máximo ${fmtValue(def, max, currency)}.` : "Sem dados no período."}`;

  if (asTable) {
    return (
      <div className="max-h-[260px] overflow-auto rounded-lg border border-ink-100">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white">
            <tr className="border-b border-ink-100 text-left text-xs uppercase tracking-wide text-ink-400">
              <th className="px-3 py-2 font-medium">Dia</th>
              {series.map((s) => (
                <th key={s.key} className="px-3 py-2 text-right font-medium">
                  {multi ? s.label : def.short}
                </th>
              ))}
              {stacked && <th className="px-3 py-2 text-right font-medium">Total</th>}
            </tr>
          </thead>
          <tbody>
            {dates.map((d, i) => (
              <tr key={d} className="border-b border-ink-50 last:border-0">
                <td className="px-3 py-1.5 text-ink-600">{fmtDayLong(d)}</td>
                {series.map((s) => (
                  <td key={s.key} className="px-3 py-1.5 text-right tabular-nums text-ink-900">
                    {fmt(s.values[i])}
                  </td>
                ))}
                {stacked && (
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-ink-950">{fmt(totals[i])}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div>
      {multi && (
        <ul className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-700">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span
                className={type === "line" ? "inline-block h-0.5 w-4 rounded" : "inline-block h-2.5 w-2.5 rounded-sm"}
                style={{ background: s.color }}
              />
              <PlatformLogo platform={s.platform} size={12} />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div ref={wrapRef} className="relative">
        <svg
          width={width}
          height={H}
          viewBox={`0 0 ${width} ${H}`}
          role="img"
          aria-label={summary}
          tabIndex={0}
          className="block touch-pan-y font-sans outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          onPointerMove={(e) => setActive(indexFromPointer(e.clientX, e.currentTarget))}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive((a) => a ?? Math.max(0, lastIdx))}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              setActive((a) => Math.max(0, (a ?? n) - 1));
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              setActive((a) => Math.min(n - 1, (a ?? -1) + 1));
            } else if (e.key === "Escape") setActive(null);
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} className={t === 0 ? "stroke-ink-200" : "stroke-ink-100"} strokeWidth={1} />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-500 text-[11px] tabular-nums">
                {fmtTick(def, t, step)}
              </text>
            </g>
          ))}
          {xLabels.map((i) => (
            <text key={i} x={xAt(i)} y={H - 8} textAnchor="middle" className="fill-ink-500 text-[11px] tabular-nums">
              {fmtDayShort(dates[i])}
            </text>
          ))}

          {type === "line" ? (
            series.map((s) => {
              const segs: { i: number; v: number }[][] = [];
              s.values.forEach((v, i) => {
                if (v === null) return;
                const last = segs[segs.length - 1];
                if (last && last[last.length - 1].i === i - 1) last.push({ i, v });
                else segs.push([{ i, v }]);
              });
              const endI = (() => {
                for (let i = n - 1; i >= 0; i--) if (s.values[i] !== null) return i;
                return -1;
              })();
              return (
                <g key={s.key}>
                  {segs.map((seg, k) =>
                    seg.length > 1 ? (
                      <g key={k}>
                        {!multi && (
                          <path
                            d={`M${xAt(seg[0].i)},${baseY} ${seg.map((p) => `L${xAt(p.i)},${y(p.v)}`).join(" ")} L${xAt(seg[seg.length - 1].i)},${baseY} Z`}
                            fill={s.color}
                            fillOpacity={0.1}
                          />
                        )}
                        <path
                          d={seg.map((p, j) => `${j === 0 ? "M" : "L"}${xAt(p.i)},${y(p.v)}`).join(" ")}
                          fill="none"
                          stroke={s.color}
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </g>
                    ) : (
                      <circle key={k} cx={xAt(seg[0].i)} cy={y(seg[0].v)} r={4} strokeWidth={2} stroke="white" fill={s.color} />
                    ),
                  )}
                  {endI >= 0 && (
                    <circle cx={xAt(endI)} cy={y(s.values[endI]!)} r={4} strokeWidth={2} stroke="white" fill={s.color} />
                  )}
                </g>
              );
            })
          ) : stacked ? (
            dates.map((_, i) => {
              let cum = 0;
              const cx = xAt(i);
              return (
                <g key={i}>
                  {series.map((s, si) => {
                    const v = s.values[i] ?? 0;
                    if (v <= 0) return null;
                    const bottom = y(cum);
                    cum += v;
                    const top = y(cum);
                    const h = bottom - top;
                    const isTop = si === series.reduce((acc, ss, k) => ((ss.values[i] ?? 0) > 0 ? k : acc), -1);
                    const r = isTop ? Math.min(4, barW / 2, h) : 0;
                    const x0 = cx - barW / 2;
                    const x1 = cx + barW / 2;
                    // 2px de superfície entre segmentos (não desenha borda).
                    const bot = cum - v > 0 && h > GAP + 2 ? bottom - GAP : bottom;
                    return (
                      <path
                        key={s.key}
                        d={`M${x0},${bot} V${top + r} ${r ? `Q${x0},${top} ${x0 + r},${top} H${x1 - r} Q${x1},${top} ${x1},${top + r}` : `H${x1}`} V${bot} Z`}
                        fill={s.color}
                        opacity={active === null || active === i ? 1 : 0.55}
                      />
                    );
                  })}
                </g>
              );
            })
          ) : (
            series.map((s, si) =>
              s.values.map((v, i) => {
                if (v === null || v <= 0) return null;
                const x0 = xAt(i) - groupW / 2 + si * (barW + (multi ? GAP : 0));
                const x1 = x0 + barW;
                const top = y(v);
                const h = baseY - top;
                const r = Math.min(4, barW / 2, h);
                return (
                  <path
                    key={`${s.key}-${i}`}
                    d={`M${x0},${baseY} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x1 - r} Q${x1},${top} ${x1},${top + r} V${baseY} Z`}
                    fill={s.color}
                    opacity={active === null || active === i ? 1 : 0.55}
                  />
                );
              }),
            )
          )}

          {labelIdx >= 0 && series[0].values[labelIdx] !== null && (
            <text
              x={Math.min(width - M.right, Math.max(M.left + 24, xAt(labelIdx)))}
              y={y(series[0].values[labelIdx]!) - 10}
              textAnchor={labelIdx > n * 0.8 && type === "line" ? "end" : "middle"}
              className="fill-ink-700 text-[12px] font-semibold"
              stroke="white"
              strokeWidth={3}
              paintOrder="stroke"
            >
              {fmt(series[0].values[labelIdx])}
            </text>
          )}

          {active !== null && type === "line" && (
            <g>
              <line x1={xAt(active)} x2={xAt(active)} y1={M.top} y2={baseY} className="stroke-ink-300" strokeWidth={1} />
              {series.map(
                (s) =>
                  s.values[active] !== null && (
                    <circle key={s.key} cx={xAt(active)} cy={y(s.values[active]!)} r={5} strokeWidth={2} stroke="white" fill={multi ? s.color : "#d97757"} />
                  ),
              )}
            </g>
          )}
        </svg>

        {active !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 min-w-40 rounded-lg border border-ink-200 bg-white px-3 py-2 shadow-md"
            style={
              xAt(active) > width / 2
                ? { left: xAt(active) - 12, transform: "translateX(-100%)" }
                : { left: xAt(active) + 12 }
            }
          >
            <p className="text-xs text-ink-500">{fmtDayLong(dates[active])}</p>
            {series.map((s) => (
              <p key={s.key} className="mt-0.5 flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 text-xs text-ink-600">
                  <span className="inline-block h-0.5 w-3 rounded" style={{ background: s.color }} />
                  {multi ? s.label : def.short}
                </span>
                <span className="text-sm font-semibold tabular-nums text-ink-950">{fmt(s.values[active])}</span>
              </p>
            ))}
            {stacked && (
              <p className="mt-1 flex items-center justify-between gap-4 border-t border-ink-100 pt-1">
                <span className="text-xs text-ink-600">Total</span>
                <span className="text-sm font-semibold tabular-nums text-ink-950">{fmt(totals[active])}</span>
              </p>
            )}
          </div>
        )}
        <div className="sr-only" aria-live="polite">
          {active !== null
            ? `${fmtDayLong(dates[active])}: ${series.map((s) => `${s.label} ${fmt(s.values[active])}`).join("; ")}`
            : ""}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cartão
// ---------------------------------------------------------------------------

// max-w-full: o <select> mede o maior nome da lista (eventos têm nomes longos)
// e, sem limite, passaria da borda do card.
const selectCls =
  "h-8 min-w-0 max-w-full truncate rounded-lg border border-ink-200 bg-white px-2 text-xs text-ink-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

/** Mensagem de falha: o cliente não vê instruções internas ("Sincronizar…"). */
function failNote(
  r: { note: string; kind: FailKind },
  audience: "interno" | "cliente",
): string {
  if (audience === "cliente" && (r.kind === "no-data" || r.kind === "no-daily")) {
    return "Os dados deste período ainda estão sendo coletados. Volte em alguns minutos.";
  }
  return r.note;
}

export function KpiChartCard({
  blocks,
  period,
  initial,
  audience = "interno",
  catalog = BASE_CATALOG,
  events = [],
}: {
  blocks: BlockLike[];
  period: PeriodKey;
  initial: ChartSpec;
  audience?: "interno" | "cliente";
  /** Catálogo com eventos e métricas personalizadas. */
  catalog?: KpiCatalog;
  /** Eventos oferecidos no seletor (os que têm dados). */
  events?: EventOption[];
}) {
  const [spec, setSpec] = useState<ChartSpec>(initial);
  const [asTable, setAsTable] = useState(false);

  const scopes = scopeOptions(blocks);
  // Visão salva que não existe mais (plataforma desconectada, ou uma só
  // plataforma) cai na primeira disponível.
  const scope: ChartScope = scopes.some((s) => s.value === spec.scope)
    ? spec.scope
    : (scopes[0]?.value ?? "comparar");
  const def = catalog.get(spec.kpi) ?? KPI_LIST[0];
  const donut = spec.type === "donut";
  // Seletor: o KPI atual sempre aparece, mesmo que o evento não tenha dados agora.
  const optionEvents = events.some((e) => spec.kpi.endsWith(`:${e.key}`))
    ? events
    : [...events, ...(spec.kpi.includes(":") && !spec.kpi.startsWith("cm:") ? [{ key: spec.kpi.split(":")[1] }] : [])];
  const kpiGroups = kpiOptionGroups(catalog, optionEvents, { additiveOnly: donut });
  const canSplitByPlatform = blocks.length >= 2;
  const by: DonutDimension = spec.by === "platform" && !canSplitByPlatform ? "campaign" : spec.by;

  const series = donut ? null : buildTimeSeries(blocks, period, scope, def.key, catalog);
  const slices = donut ? buildDonut(blocks, period, scope, by, def.key, catalog) : null;

  function setType(type: ChartType) {
    setSpec((s) => ({
      ...s,
      type,
      kpi: type === "donut" && !isAdditiveKpi(s.kpi) ? "spend" : s.kpi,
    }));
    setAsTable(false);
  }

  const scopeLabel = scopes.find((s) => s.value === scope)?.label ?? "";
  const title = donut
    ? `${def.label} por ${by === "platform" ? "plataforma" : "campanha"}`
    : `${def.label} por dia`;
  const subtitle = donut && by === "platform" ? "Todas as plataformas" : scopeLabel;

  const btn = (on: boolean) =>
    `rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
      on ? "bg-brand-500 text-white" : "text-ink-600 hover:bg-ink-100"
    }`;

  return (
    <Card className="min-w-0 p-4">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-ink-800">{title}</h3>
          <p className="truncate text-xs text-ink-500">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1">
          {CHART_TYPES.map((t) => (
            <button key={t} type="button" className={btn(spec.type === t && !asTable)} onClick={() => setType(t)}>
              {CHART_TYPE_LABEL[t]}
            </button>
          ))}
          <button type="button" className={btn(asTable)} onClick={() => setAsTable((v) => !v)}>
            Tabela
          </button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <select
          aria-label="KPI do gráfico"
          value={def.key}
          onChange={(e) => setSpec((s) => ({ ...s, kpi: e.target.value as ChartSpec["kpi"] }))}
          className={selectCls}
        >
          {kpiGroups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.options.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {donut && canSplitByPlatform && (
          <select
            aria-label="Dividir por"
            value={by}
            onChange={(e) => setSpec((s) => ({ ...s, by: e.target.value as DonutDimension }))}
            className={selectCls}
          >
            <option value="campaign">Por campanha</option>
            <option value="platform">Por plataforma</option>
          </select>
        )}
        {!(donut && by === "platform") && (
          <select
            aria-label="Visão do gráfico"
            value={scope}
            onChange={(e) => setSpec((s) => ({ ...s, scope: e.target.value as ChartScope }))}
            className={selectCls}
          >
            {scopes.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {!donut && series && !series.ok && <p className="rounded-lg bg-ink-50 px-3 py-6 text-center text-sm text-ink-500">{failNote(series, audience)}</p>}
      {!donut && series?.ok && (
        <SeriesChart
          key={`${scope}-${def.key}-${spec.type}`}
          dates={series.dates}
          series={series.series}
          def={def}
          currency={series.currency}
          type={spec.type as "line" | "bar"}
          stacked={spec.type === "bar" && series.stackable}
          asTable={asTable}
        />
      )}

      {donut && slices && !slices.ok && <p className="rounded-lg bg-ink-50 px-3 py-6 text-center text-sm text-ink-500">{failNote(slices, audience)}</p>}
      {donut && slices?.ok &&
        (asTable ? (
          <div className="max-h-[260px] overflow-auto rounded-lg border border-ink-100">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-ink-100 text-left text-xs uppercase tracking-wide text-ink-400">
                  <th className="px-3 py-2 font-medium">{by === "platform" ? "Plataforma" : "Campanha"}</th>
                  <th className="px-3 py-2 text-right font-medium">{def.short}</th>
                  <th className="px-3 py-2 text-right font-medium">%</th>
                </tr>
              </thead>
              <tbody>
                {slices.slices.map((s) => (
                  <tr key={s.key} className="border-b border-ink-50 last:border-0">
                    <td className="px-3 py-1.5 text-ink-700">{s.label}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-ink-900">{fmtValue(def, s.value, slices.currency)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-ink-500">{fmtPercent(s.value / slices.total, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <KpiDonut
            slices={slices.slices}
            total={slices.total}
            format={(v) => fmtValue(def, v, slices.currency)}
            compactFormat={(v) => fmtCompactValue(def, v, slices.currency)}
            centerLabel="Total"
          />
        ))}
    </Card>
  );
}
