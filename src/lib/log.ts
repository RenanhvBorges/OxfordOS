import * as Sentry from "@sentry/nextjs";
import { redact, serializeError } from "./observability/redact";

/**
 * Logger estruturado (uma linha JSON por evento, lida pelos logs da Vercel).
 *
 * - Campos sensíveis e e-mails são removidos (observability/redact.ts).
 * - Identifique pessoas só por id: `log.error("...", { userId })`.
 * - `log.error` com `err` também envia a exceção ao Sentry (sem efeito se o
 *   Sentry não estiver configurado).
 */
type Fields = Record<string, unknown> & { err?: unknown };
type Level = "info" | "warn" | "error";

function write(level: Level, msg: string, fields: Fields = {}) {
  const { err, ...rest } = fields;
  const entry: Record<string, unknown> = {
    ts: new Date().toISOString(),
    level,
    msg,
    ...(redact(rest) as Record<string, unknown>),
  };
  if (err !== undefined) entry.err = err instanceof Error ? serializeError(err) : redact(err);

  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);

  if (level === "error" && err !== undefined) {
    Sentry.captureException(err, { extra: { msg, ...(redact(rest) as Record<string, unknown>) } });
  }
}

export const log = {
  info: (msg: string, fields?: Fields) => write("info", msg, fields),
  warn: (msg: string, fields?: Fields) => write("warn", msg, fields),
  error: (msg: string, fields?: Fields) => write("error", msg, fields),
};
