/**
 * Datas no fuso da Oxford (Brasília). O servidor roda em UTC (Vercel), então
 * todo campo de data/hora digitado é interpretado e exibido em
 * America/Sao_Paulo — sem horário de verão desde 2019 (UTC-3 fixo).
 */
export const TZ = "America/Sao_Paulo";
const OFFSET_MS = -3 * 60 * 60 * 1000;

/** "yyyy-MM-ddTHH:mm" ou "yyyy-MM-dd" (horário de Brasília) → Date. */
export function parseLocalInput(value: string | null | undefined): Date | null {
  if (!value) return null;
  const v = value.length === 10 ? `${value}T00:00` : value;
  const d = new Date(`${v}:00-03:00`);
  return isNaN(d.getTime()) ? null : d;
}

/** Date → "yyyy-MM-ddTHH:mm" no horário de Brasília (para inputs). */
export function toLocalInput(d: Date | null | undefined): string | null {
  if (!d) return null;
  return new Date(d.getTime() + OFFSET_MS).toISOString().slice(0, 16);
}

/** Date → "yyyy-MM-dd" no horário de Brasília. */
export function toLocalDay(d: Date): string {
  return new Date(d.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}
