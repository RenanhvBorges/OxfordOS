"use client";

import { useState } from "react";
import { PlatformLogo } from "@/components/platform-logo";
import type { Slice } from "@/lib/ads/chart-data";

/**
 * Rosca (parte-do-todo), no máximo 6 fatias (5 + "Outras"). Fatias separadas
 * por 2px de superfície, destaque ao passar o mouse/focar, legenda com valor e
 * percentual (as cores claras não dependem só de contraste: o valor está no texto).
 */
const SIZE = 168;
const C = SIZE / 2;
const R_OUT = 76;
const R_IN = 50;

function arcPath(a0: number, a1: number): string {
  const p = (r: number, a: number) => [C + r * Math.cos(a), C + r * Math.sin(a)];
  const [x0, y0] = p(R_OUT, a0);
  const [x1, y1] = p(R_OUT, a1);
  const [xi0, yi0] = p(R_IN, a1);
  const [xi1, yi1] = p(R_IN, a0);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${x0},${y0} A${R_OUT},${R_OUT} 0 ${large} 1 ${x1},${y1} L${xi0},${yi0} A${R_IN},${R_IN} 0 ${large} 0 ${xi1},${yi1} Z`;
}

export function KpiDonut({
  slices,
  total,
  format,
  compactFormat,
  centerLabel,
}: {
  slices: Slice[];
  total: number;
  format: (v: number) => string;
  /** Formato curto para o centro da rosca. */
  compactFormat: (v: number) => string;
  centerLabel: string;
}) {
  const [active, setActive] = useState<number | null>(null);

  const arcs = slices.reduce<{ a0: number; a1: number }[]>((acc, s) => {
    const a0 = acc.length ? acc[acc.length - 1].a1 : -Math.PI / 2;
    const sweep = Math.min((s.value / total) * Math.PI * 2, Math.PI * 2 - 0.0001);
    acc.push({ a0, a1: a0 + sweep });
    return acc;
  }, []);

  const act = active !== null ? slices[active] : null;
  const pct = (v: number) =>
    new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 }).format(v / total);

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <svg
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={`Rosca com ${slices.length} fatias. ${slices
          .map((s) => `${s.label}: ${format(s.value)} (${pct(s.value)})`)
          .join("; ")}.`}
        className="shrink-0 font-sans"
        onPointerLeave={() => setActive(null)}
      >
        {slices.map((s, i) => (
          <path
            key={s.key}
            d={arcPath(arcs[i].a0, arcs[i].a1)}
            fill={s.color}
            stroke="white"
            strokeWidth={2}
            tabIndex={0}
            aria-label={`${s.label}: ${format(s.value)} (${pct(s.value)})`}
            className="cursor-default outline-none transition-opacity focus-visible:opacity-100"
            style={{ opacity: active === null || active === i ? 1 : 0.4 }}
            onPointerEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
          />
        ))}
        <text x={C} y={C - 4} textAnchor="middle" pointerEvents="none" className="fill-ink-950 text-[17px] font-semibold">
          {compactFormat(act ? act.value : total)}
        </text>
        <text x={C} y={C + 14} textAnchor="middle" pointerEvents="none" className="fill-ink-500 text-[11px]">
          {act ? pct(act.value) : centerLabel}
        </text>
      </svg>

      <ul className="min-w-0 flex-1 basis-44 space-y-0.5">
        {slices.map((s, i) => (
          <li
            key={s.key}
            onPointerEnter={() => setActive(i)}
            onPointerLeave={() => setActive(null)}
            className={`flex items-start gap-2 rounded-md px-1.5 py-1 transition-colors ${
              active === i ? "bg-ink-50" : ""
            }`}
          >
            <span className="mt-1 inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: s.color }} />
            <div className="min-w-0 flex-1">
              {/* Nome inteiro (até 2 linhas); valor e % logo abaixo. */}
              <p className="flex items-start gap-1.5 text-sm leading-snug text-ink-700" title={s.label}>
                {s.platform && s.platform !== "geral" && (
                  <PlatformLogo platform={s.platform} size={12} className="mt-0.5 shrink-0" />
                )}
                <span className="line-clamp-2 break-words">{s.label}</span>
              </p>
              <p className="text-sm tabular-nums">
                <span className="font-semibold text-ink-950">{format(s.value)}</span>
                <span className="ml-2 text-xs text-ink-500">{pct(s.value)}</span>
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
