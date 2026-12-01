/**
 * Formatação e descrição de agendamentos. Funções puras, sem dependências:
 * usadas também em componentes de cliente (por isso ficam fora de cron.ts,
 * que carrega o interpretador de cron).
 */

export const TIMEZONES: { id: string; label: string }[] = [
  { id: "America/Sao_Paulo", label: "Brasília (UTC−3)" },
  { id: "America/Manaus", label: "Manaus (UTC−4)" },
  { id: "America/Cuiaba", label: "Cuiabá (UTC−4)" },
  { id: "America/Rio_Branco", label: "Rio Branco (UTC−5)" },
  { id: "America/Noronha", label: "Fernando de Noronha (UTC−2)" },
  { id: "UTC", label: "UTC" },
];

export function formatInTz(date: Date | string, tz: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
  }).format(new Date(date));
}

/** Descrição legível dos cron mais comuns; senão devolve o próprio cron. */
export function describeCron(expr: string): string {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) return expr;
  const [min, hour, dom, mon, dow] = f;
  const hhmm = (h: string, m: string) => `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
  const num = (v: string) => /^\d+$/.test(v);
  const names = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  if (num(min) && hour === "*" && dom === "*" && mon === "*" && dow === "*") return `A cada hora, no minuto ${min}`;
  if (num(min) && num(hour) && dom === "*" && mon === "*") {
    if (dow === "*") return `Todo dia, ${hhmm(hour, min)}`;
    if (dow === "1-5") return `Dias úteis, ${hhmm(hour, min)}`;
    if (/^[0-7]$/.test(dow)) return `Toda ${names[Number(dow) % 7]}, ${hhmm(hour, min)}`;
  }
  if (num(min) && num(hour) && num(dom) && mon === "*" && dow === "*") return `Todo mês, dia ${dom}, ${hhmm(hour, min)}`;
  return `Cron: ${expr}`;
}

// ---------------------------------------------------------------------------
// Atalhos de frequência do formulário (viram um cron de 5 campos)
// ---------------------------------------------------------------------------

export type Freq = "hora" | "diaria" | "uteis" | "semanal" | "mensal" | "uma_vez" | "cron";

export const FREQ_LABEL: Record<Freq, string> = {
  hora: "A cada hora",
  diaria: "Todo dia",
  uteis: "Dias úteis (seg–sex)",
  semanal: "Toda semana",
  mensal: "Todo mês",
  uma_vez: "Uma vez",
  cron: "Cron avançado",
};

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export interface Preset {
  freq: Freq;
  minute: string; // "0".."59" (a cada hora)
  time: string; // "HH:mm"
  weekday: string; // "0".."6"
  monthDay: string; // "1".."31"
  customCron: string;
}

export const DEFAULT_PRESET: Preset = {
  freq: "diaria",
  minute: "0",
  time: "09:00",
  weekday: "1",
  monthDay: "1",
  customCron: "0 9 * * 1-5",
};

/** Monta o cron a partir do atalho escolhido. */
export function presetToCron(p: Preset): string {
  const [hh, mm] = p.time.split(":").map((v) => String(Number(v) || 0));
  switch (p.freq) {
    case "hora":
      return `${Number(p.minute) || 0} * * * *`;
    case "diaria":
      return `${mm} ${hh} * * *`;
    case "uteis":
      return `${mm} ${hh} * * 1-5`;
    case "semanal":
      return `${mm} ${hh} * * ${p.weekday}`;
    case "mensal":
      return `${mm} ${hh} ${p.monthDay} * *`;
    default:
      return p.customCron.trim();
  }
}

/** Faz o caminho inverso (ao editar): reconhece os cron gerados pelos atalhos. */
export function cronToPreset(cron: string | null): Preset {
  const base = { ...DEFAULT_PRESET };
  if (!cron) return base;
  const f = cron.trim().split(/\s+/);
  if (f.length === 5) {
    const [min, hour, dom, mon, dow] = f;
    const n = (v: string) => /^\d+$/.test(v);
    const time = n(min) && n(hour) ? `${hour.padStart(2, "0")}:${min.padStart(2, "0")}` : null;
    if (n(min) && hour === "*" && dom === "*" && mon === "*" && dow === "*") return { ...base, freq: "hora", minute: min };
    if (time && dom === "*" && mon === "*") {
      if (dow === "*") return { ...base, freq: "diaria", time };
      if (dow === "1-5") return { ...base, freq: "uteis", time };
      if (/^[0-6]$/.test(dow)) return { ...base, freq: "semanal", time, weekday: dow };
    }
    if (time && n(dom) && mon === "*" && dow === "*") return { ...base, freq: "mensal", time, monthDay: dom };
  }
  return { ...base, freq: "cron", customCron: cron };
}

/** "em 3 h", "em 12 min", "amanhã"... para horários futuros (o passado usa fmtRelative). */
export function fmtUntil(date: Date | string, now: number = Date.now()): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const min = Math.round((d.getTime() - now) / 60000);
  if (min <= 0) return "agora";
  if (min < 60) return `em ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `em ${h} h`;
  const days = Math.round(h / 24);
  return days === 1 ? "amanhã" : `em ${days} dias`;
}

/** Texto simples de um trecho em markdown (para prévias de notificação). */
export function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^[\s:|-]*-[\s:|-]*$/gm, " ") // linha separadora de tabela (|---|---|) e régua (---)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_`~|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
