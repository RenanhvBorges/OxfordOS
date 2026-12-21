import * as Sentry from "@sentry/nextjs";
import { baseSentryOptions } from "@/lib/observability/sentry-options";

/**
 * Monitoramento de erros no servidor (Fase 1 da escala, ADR-0007).
 * Desligado enquanto SENTRY_DSN não estiver definido no ambiente.
 */
export async function register() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    Sentry.init(baseSentryOptions(dsn));
  }
}

// Erros de Server Components, Route Handlers, Server Actions e proxy.
// Sem Sentry.init, a chamada não envia nada.
export const onRequestError = Sentry.captureRequestError;
