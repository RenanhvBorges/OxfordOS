import type { Period } from "@/lib/ads/types";

/**
 * Janelas de cada período no fuso da loja, com a mesma convenção dos
 * date_presets da Meta / Google: "últimos 7/30 dias" terminam ONTEM (não
 * incluem hoje); "hoje" e "este mês" vão até agora. `end` é exclusivo.
 */
export interface DateRange {
  start: Date;
  end: Date;
}

interface Ymd {
  y: number;
  m: number; // 1-12
  d: number;
}

function tzParts(date: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get("year"), m: get("month"), d: get("day"), hh: get("hour"), mm: get("minute"), ss: get("second") };
}

/** Diferença (ms) entre o horário local do fuso e o UTC, em dado instante. */
function tzOffsetMs(date: Date, tz: string): number {
  const p = tzParts(date, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instante UTC da meia-noite local de y-m-d (aceita d/m fora da faixa). */
function localMidnight({ y, m, d }: Ymd, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - tzOffsetMs(new Date(guess), tz);
  return new Date(guess - tzOffsetMs(new Date(first), tz));
}

export function periodRanges(now: Date, tz: string): Record<Period, DateRange> {
  const t = tzParts(now, tz);
  const today: Ymd = { y: t.y, m: t.m, d: t.d };
  const day = (offset: number) => localMidnight({ ...today, d: today.d + offset }, tz);
  const thisMonth = localMidnight({ y: today.y, m: today.m, d: 1 }, tz);
  const lastMonth = localMidnight({ y: today.y, m: today.m - 1, d: 1 }, tz);

  return {
    today: { start: day(0), end: now },
    last_7d: { start: day(-7), end: day(0) },
    last_30d: { start: day(-30), end: day(0) },
    this_month: { start: thisMonth, end: now },
    last_month: { start: lastMonth, end: thisMonth },
  };
}
