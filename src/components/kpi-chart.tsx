"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/ui";
import { KPI_LIST, KPI_BY_KEY, kpiValue, type KpiDef } from "@/lib/ads/kpis";
import type { DailyPoint } from "@/lib/ads/types";
import {
  fmtCurrency,
  fmtNumber,
  fmtPercent,
  fmtDecimal,
  fmtCompact,
} from "@/lib/format";

/**
 * Gráfico diário de UM KPI (linha ou barras), em SVG puro.
 * Segue as regras do guia de dataviz: série única (sem legenda — o título diz
 * o que é), linha 2px, marcador ≥ 8px com anel da cor da superfície, barras
 * ≤ 24px com topo arredondado, grade hairline sólida, crosshair + tooltip,
 * navegação por teclado e a mesma informação em tabela.
 */

const H = 220;
const M = { top: 18, right: 16, bottom: 28, left: 52 };
const BAR_MAX = 24;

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

export function KpiChartCard({
  points,
  platform,
  currency,
  initialKpi,
}: {
  points: DailyPoint[];
  platform: string;
  currency: string;
  initialKpi: string;
}) {
  const [kpi, setKpi] = useState(initialKpi);
  const [type, setType] = useState<"line" | "bar">("line");
  const [asTable, setAsTable] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [wrapRef, width] = useWidth<HTMLDivElement>();

  const def = KPI_BY_KEY[kpi] ?? KPI_LIST[0];
  const options = KPI_LIST.filter((k) => !("breakdown" in k && k.breakdown) || platform === "meta_ads");

  const values = useMemo(
    () => points.map((p) => kpiValue(def.key, p, platform)),
    [points, def.key, platform],
  );
  const n = points.length;
  const present = values.filter((v): v is number => v !== null);
  const max = present.length ? Math.max(...present) : 0;
  const min = present.length ? Math.min(...present) : 0;

  // Escala Y (sempre a partir de 0) e posições X.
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
  const barW = Math.min(BAR_MAX, band * 0.7);

  // Segmentos contínuos da linha (null interrompe).
  const segments: { i: number; v: number }[][] = [];
  values.forEach((v, i) => {
    if (v === null) return;
    const last = segments[segments.length - 1];
    if (last && last[last.length - 1].i === i - 1) last.push({ i, v });
    else segments.push([{ i, v }]);
  });

  const lastIdx = (() => {
    for (let i = n - 1; i >= 0; i--) if (values[i] !== null) return i;
    return -1;
  })();
  const peakIdx = present.length ? values.findIndex((v) => v === max) : -1;
  const labelIdx = type === "line" ? lastIdx : peakIdx;

  // Rótulos do eixo X sem sobreposição.
  const maxLabels = Math.max(2, Math.floor(plotW / 64));
  const xStep = Math.max(1, Math.ceil((n - 1) / (maxLabels - 1)));
  const xLabels: number[] = [];
  for (let i = 0; i < n; i += xStep) xLabels.push(i);

  function indexFromPointer(clientX: number, el: SVGSVGElement) {
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    if (type === "bar") return Math.min(n - 1, Math.max(0, Math.floor((x - M.left) / band)));
    if (n === 1) return 0;
    return Math.min(n - 1, Math.max(0, Math.round(((x - M.left) / plotW) * (n - 1))));
  }

  const activeValue = active !== null ? values[active] : null;
  const summary = `${def.label} por dia, ${n} dias, de ${fmtDayShort(points[0].date)} a ${fmtDayShort(points[n - 1].date)}.${
    present.length
      ? ` Mínimo ${fmtValue(def, min, currency)}, máximo ${fmtValue(def, max, currency)}.`
      : " Sem dados no período."
  }`;

  const btn = (on: boolean) =>
    `rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
      on ? "bg-brand-500 text-white" : "text-ink-600 hover:bg-ink-100"
    }`;

  return (
    <Card className="min-w-0 p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-ink-800">{def.label} por dia</h3>
          <p className="text-xs text-ink-500">
            {fmtDayShort(points[0].date)} – {fmtDayShort(points[n - 1].date)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <select
            aria-label="KPI do gráfico"
            value={def.key}
            onChange={(e) => {
              setKpi(e.target.value);
              setActive(null);
            }}
            className="h-8 rounded-lg border border-ink-200 bg-white px-2 text-xs text-ink-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          >
            {options.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
          <button type="button" className={btn(type === "line" && !asTable)} onClick={() => { setType("line"); setAsTable(false); }}>
            Linha
          </button>
          <button type="button" className={btn(type === "bar" && !asTable)} onClick={() => { setType("bar"); setAsTable(false); }}>
            Barras
          </button>
          <button type="button" className={btn(asTable)} onClick={() => setAsTable((v) => !v)}>
            Tabela
          </button>
        </div>
      </div>

      {asTable ? (
        <div className="max-h-[220px] overflow-auto rounded-lg border border-ink-100">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-ink-100 text-left text-xs uppercase tracking-wide text-ink-400">
                <th className="px-3 py-2 font-medium">Dia</th>
                <th className="px-3 py-2 text-right font-medium">{def.short}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={p.date} className="border-b border-ink-50 last:border-0">
                  <td className="px-3 py-1.5 text-ink-600">{fmtDayLong(p.date)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-ink-900">
                    {values[i] === null ? "—" : fmtValue(def, values[i]!, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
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
            {/* Grade e eixo Y */}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} className={t === 0 ? "stroke-ink-200" : "stroke-ink-100"} strokeWidth={1} />
                <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-500 text-[11px] tabular-nums">
                  {fmtTick(def, t, step)}
                </text>
              </g>
            ))}

            {/* Eixo X */}
            {xLabels.map((i) => (
              <text key={i} x={xAt(i)} y={H - 8} textAnchor="middle" className="fill-ink-500 text-[11px] tabular-nums">
                {fmtDayShort(points[i].date)}
              </text>
            ))}

            {/* Marcas */}
            {type === "line" ? (
              <>
                {segments.map((seg, k) =>
                  seg.length > 1 ? (
                    <g key={k}>
                      <path
                        d={`M${xAt(seg[0].i)},${baseY} ${seg.map((p) => `L${xAt(p.i)},${y(p.v)}`).join(" ")} L${xAt(seg[seg.length - 1].i)},${baseY} Z`}
                        className="fill-brand-400/10"
                      />
                      <path
                        d={seg.map((p, j) => `${j === 0 ? "M" : "L"}${xAt(p.i)},${y(p.v)}`).join(" ")}
                        fill="none"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="stroke-brand-400"
                      />
                    </g>
                  ) : (
                    <circle key={k} cx={xAt(seg[0].i)} cy={y(seg[0].v)} r={4} strokeWidth={2} className="fill-brand-400 stroke-white" />
                  ),
                )}
                {lastIdx >= 0 && (
                  <circle cx={xAt(lastIdx)} cy={y(values[lastIdx]!)} r={4} strokeWidth={2} className="fill-brand-400 stroke-white" />
                )}
              </>
            ) : (
              values.map((v, i) => {
                if (v === null || v <= 0) return null;
                const cx = xAt(i);
                const top = y(v);
                const h = baseY - top;
                const r = Math.min(4, barW / 2, h);
                const x0 = cx - barW / 2;
                const x1 = cx + barW / 2;
                return (
                  <path
                    key={i}
                    d={`M${x0},${baseY} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x1 - r} Q${x1},${top} ${x1},${top + r} V${baseY} Z`}
                    className={i === active ? "fill-brand-600" : "fill-brand-400"}
                  />
                );
              })
            )}

            {/* Rótulo seletivo: ponto final (linha) ou pico (barras) */}
            {labelIdx >= 0 && values[labelIdx] !== null && (
              <text
                x={Math.min(width - M.right, Math.max(M.left + 24, xAt(labelIdx)))}
                y={y(values[labelIdx]!) - 10}
                textAnchor={labelIdx > n * 0.8 && type === "line" ? "end" : "middle"}
                className="fill-ink-700 text-[12px] font-semibold"
                stroke="white"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {fmtValue(def, values[labelIdx]!, currency)}
              </text>
            )}

            {/* Crosshair + marcador ativo (linha) */}
            {active !== null && type === "line" && (
              <g>
                <line x1={xAt(active)} x2={xAt(active)} y1={M.top} y2={baseY} className="stroke-ink-300" strokeWidth={1} />
                {activeValue !== null && (
                  <circle cx={xAt(active)} cy={y(activeValue)} r={5} strokeWidth={2} className="fill-accent-500 stroke-white" />
                )}
              </g>
            )}
          </svg>

          {active !== null && (
            <div
              className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-lg border border-ink-200 bg-white px-3 py-2 shadow-md"
              style={
                xAt(active) > width / 2
                  ? { left: xAt(active) - 12, transform: "translateX(-100%)" }
                  : { left: xAt(active) + 12 }
              }
            >
              <p className="text-xs text-ink-500">{fmtDayLong(points[active].date)}</p>
              <p className="text-base font-semibold leading-tight text-ink-950">
                {activeValue === null ? "—" : fmtValue(def, activeValue, currency)}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-600">
                <span className="inline-block h-0.5 w-3 rounded bg-brand-400" />
                {def.short}
              </p>
            </div>
          )}
          <div className="sr-only" aria-live="polite">
            {active !== null
              ? `${fmtDayLong(points[active].date)}: ${activeValue === null ? "sem valor" : fmtValue(def, activeValue, currency)}`
              : ""}
          </div>
        </div>
      )}
    </Card>
  );
}
