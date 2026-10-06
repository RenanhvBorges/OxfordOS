// Resultados manuais (clientes sem acesso às APIs). Cálculos puros, sem deps
// de servidor: usados pela página (server) e pelo painel (client).

export interface ManualBaseline {
  contractStartDate: string | null; // YYYY-MM-DD
  dailySpend: number | null;
  dailyOrders: number | null;
  avgTicket: number | null;
  notes: string | null;
}

export interface ManualMonth {
  id: string;
  month: string; // YYYY-MM-01
  adSpend: number;
  orders: number;
  revenue: number;
  notes: string | null;
}

export interface MonthKpis extends ManualMonth {
  /** Dias considerados no mês (parcial no mês do contrato e no mês corrente). */
  days: number;
  ordersPerDay: number;
  revenuePerDay: number;
  spendPerDay: number;
  avgTicket: number;
  roas: number;
  partial: boolean;
}

export interface BaselineKpis {
  spendPerDay: number;
  ordersPerDay: number;
  avgTicket: number;
  revenuePerDay: number;
  roas: number;
}

/** Data de hoje (YYYY-MM-DD) no fuso de São Paulo. */
export function todayISO(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    new Date(),
  );
}

function lastDayOfMonth(monthISO: string): string {
  const [y, m] = monthISO.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${monthISO.slice(0, 7)}-${String(d).padStart(2, "0")}`;
}

function daysBetween(startISO: string, endISO: string): number {
  const ms = Date.parse(`${endISO}T00:00:00Z`) - Date.parse(`${startISO}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

const div = (a: number, b: number) => (b > 0 ? a / b : 0);

export function computeMonth(
  row: ManualMonth,
  contractStartDate: string | null,
  today: string,
): MonthKpis {
  const monthStart = row.month;
  const monthEnd = lastDayOfMonth(row.month);
  const start =
    contractStartDate && contractStartDate > monthStart && contractStartDate <= monthEnd
      ? contractStartDate
      : monthStart;
  const end = today >= monthStart && today < monthEnd ? today : monthEnd;
  const days = Math.max(1, daysBetween(start, end));
  return {
    ...row,
    days,
    partial: start !== monthStart || end !== monthEnd,
    ordersPerDay: div(row.orders, days),
    revenuePerDay: div(row.revenue, days),
    spendPerDay: div(row.adSpend, days),
    avgTicket: div(row.revenue, row.orders),
    roas: div(row.revenue, row.adSpend),
  };
}

export function computeBaseline(b: ManualBaseline | null): BaselineKpis | null {
  if (!b || b.dailyOrders == null || b.avgTicket == null) return null;
  const revenuePerDay = b.dailyOrders * b.avgTicket;
  const spendPerDay = b.dailySpend ?? 0;
  return {
    spendPerDay,
    ordersPerDay: b.dailyOrders,
    avgTicket: b.avgTicket,
    revenuePerDay,
    roas: div(revenuePerDay, spendPerDay),
  };
}

/** Variação relativa (ex: 0.5 = +50%). null quando não há base. */
export function delta(current: number, base: number): number | null {
  return base > 0 ? current / base - 1 : null;
}

export const MONTH_LABEL = (monthISO: string) => {
  const [y, m] = monthISO.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
};
