import { CronExpressionParser } from "cron-parser";
import { TIMEZONES } from "./schedule-format";

/**
 * Cálculo de agendamentos (cron de 5 campos + fuso). Sem "server-only": só
 * funções puras. Os horários são sempre instantes UTC (Date); o fuso só
 * decide em que hora local o cron dispara.
 */

/** Intervalo mínimo entre duas execuções: protege custo de IA e cota das APIs (PRD §12.4). */
export const MIN_INTERVAL_MS = 60 * 60 * 1000;

export function isValidTimezone(tz: string): boolean {
  return TIMEZONES.some((t) => t.id === tz);
}

export type CronCheck = { ok: true; next: Date } | { ok: false; error: string };

/** Valida um cron de 5 campos, a regra de intervalo mínimo e devolve a próxima execução. */
export function checkCron(expr: string, tz: string, from: Date = new Date()): CronCheck {
  const clean = expr.trim().replace(/\s+/g, " ");
  if (clean.length > 100) return { ok: false, error: "A expressão é longa demais." };
  if (clean.split(" ").length !== 5) {
    return { ok: false, error: "Use 5 campos: minuto hora dia mês dia-da-semana (ex: 0 9 * * 1-5)." };
  }
  if (/[Hh]/.test(clean.replace(/[A-Za-z]{3}/g, ""))) {
    return { ok: false, error: "O caractere H (aleatório) não é aceito." };
  }
  try {
    const it = CronExpressionParser.parse(clean, { tz, currentDate: from });
    const times: number[] = [];
    for (let i = 0; i < 12; i++) times.push(it.next().toDate().getTime());
    for (let i = 1; i < times.length; i++) {
      if (times[i] - times[i - 1] < MIN_INTERVAL_MS) {
        return { ok: false, error: "O intervalo mínimo entre execuções é de 1 hora." };
      }
    }
    return { ok: true, next: new Date(times[0]) };
  } catch (err) {
    return { ok: false, error: `Expressão inválida: ${err instanceof Error ? err.message : "erro"}.` };
  }
}

/** As próximas `n` execuções de um cron; lista vazia se for inválido. */
export function nextCronRuns(expr: string, tz: string, n: number, from: Date = new Date()): Date[] {
  try {
    const it = CronExpressionParser.parse(expr, { tz, currentDate: from });
    return Array.from({ length: n }, () => it.next().toDate());
  } catch {
    return [];
  }
}

/** Próxima execução depois de `from`; null se o cron for inválido. */
export function nextCronRun(expr: string, tz: string, from: Date = new Date()): Date | null {
  try {
    return CronExpressionParser.parse(expr, { tz, currentDate: from }).next().toDate();
  } catch {
    return null;
  }
}

function tzOffsetMs(date: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Converte "YYYY-MM-DDTHH:mm" (hora local no fuso `tz`) para o instante UTC. */
export function localToUtc(local: string, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const off1 = tzOffsetMs(new Date(naive), tz);
  let t = naive - off1;
  const off2 = tzOffsetMs(new Date(t), tz);
  if (off2 !== off1) t = naive - off2;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Instante UTC → "YYYY-MM-DDTHH:mm" no fuso `tz` (valor de <input type="datetime-local">). */
export function utcToLocalInput(date: Date, tz: string): string {
  const off = tzOffsetMs(date, tz);
  return new Date(date.getTime() + off).toISOString().slice(0, 16);
}
