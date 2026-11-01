/**
 * Horas úteis da Oxford (fuso de Brasília, UTC-3 fixo).
 *
 * Regra do prazo de chamados ("24 horas úteis"): só contam as horas dentro do
 * expediente — segunda a sexta, das 9h às 18h. Fora disso o relógio do prazo
 * fica parado. Feriados NÃO são considerados (não há calendário no sistema);
 * para incluir, preencha HOLIDAYS com datas "yyyy-MM-dd".
 */
export const BUSINESS = {
  startHour: 9,
  endHour: 18,
  /** 0 = domingo … 6 = sábado. */
  workDays: [1, 2, 3, 4, 5],
} as const;

export const HOLIDAYS: readonly string[] = [];

const OFFSET_MS = 3 * 60 * 60 * 1000;
const MIN = 60 * 1000;
const DAY_MS = 24 * 60 * MIN;
/** Teto de varredura (dias) para nunca entrar em loop longo. */
const MAX_SCAN_DAYS = 400;

/** Instante → "relógio de Brasília" (campos UTC representam a hora local). */
const toLocal = (d: Date) => d.getTime() - OFFSET_MS;
const fromLocal = (ms: number) => new Date(ms + OFFSET_MS);

const dayStartLocal = (ms: number) => Math.floor(ms / DAY_MS) * DAY_MS;
const dayKey = (dayStartMs: number) => new Date(dayStartMs).toISOString().slice(0, 10);

function isWorkDay(dayStartMs: number): boolean {
  const dow = new Date(dayStartMs).getUTCDay();
  return (
    (BUSINESS.workDays as readonly number[]).includes(dow) &&
    !HOLIDAYS.includes(dayKey(dayStartMs))
  );
}

/** [início, fim) do expediente do dia, em ms do relógio local. */
function windowOf(dayStartMs: number): [number, number] {
  return [
    dayStartMs + BUSINESS.startHour * 60 * MIN,
    dayStartMs + BUSINESS.endHour * 60 * MIN,
  ];
}

/** Soma `minutes` minutos de expediente a partir de `from`. */
export function addBusinessMinutes(from: Date, minutes: number): Date {
  let cursor = toLocal(from);
  let remaining = Math.max(0, minutes);
  for (let i = 0; i < MAX_SCAN_DAYS * 2; i++) {
    const day = dayStartLocal(cursor);
    if (isWorkDay(day)) {
      const [open, close] = windowOf(day);
      const start = Math.max(cursor, open);
      if (start < close) {
        const available = (close - start) / MIN;
        if (remaining <= available) return fromLocal(start + remaining * MIN);
        remaining -= available;
      }
    }
    cursor = day + DAY_MS; // próximo dia, 00:00 local
  }
  return fromLocal(cursor);
}

/**
 * Minutos de expediente entre `a` e `b` (positivo se b > a; negativo se b
 * já passou de a — ex: prazo vencido).
 */
export function businessMinutesBetween(a: Date, b: Date): number {
  if (b.getTime() < a.getTime()) return -businessMinutesBetween(b, a);
  const end = toLocal(b);
  let cursor = toLocal(a);
  let total = 0;
  for (let i = 0; i < MAX_SCAN_DAYS && cursor < end; i++) {
    const day = dayStartLocal(cursor);
    if (isWorkDay(day)) {
      const [open, close] = windowOf(day);
      const from = Math.max(cursor, open);
      const to = Math.min(end, close);
      if (to > from) total += (to - from) / MIN;
    }
    cursor = day + DAY_MS;
  }
  return total;
}

/** "11h 30min", "45min", "2 dias úteis"… para exibir quanto falta/atrasou. */
export function formatBusinessMinutes(minutes: number): string {
  const m = Math.abs(Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}min`;
  return rest === 0 ? `${h}h` : `${h}h ${rest}min`;
}

/**
 * D+N em dias úteis: `days` dias úteis depois do dia de `from` (no fuso de
 * Brasília), às `hour` horas. D+0 é o próprio dia — ou o próximo dia útil,
 * se `from` cair em fim de semana ou feriado.
 */
export function businessDayAt(from: Date, days: number, hour: number): Date {
  let day = dayStartLocal(toLocal(from));
  for (let i = 0; !isWorkDay(day) && i < MAX_SCAN_DAYS; i++) day += DAY_MS;
  let left = Math.max(0, Math.floor(days));
  for (let i = 0; left > 0 && i < MAX_SCAN_DAYS * 2; i++) {
    day += DAY_MS;
    if (isWorkDay(day)) left--;
  }
  return fromLocal(day + hour * 60 * MIN);
}
