import * as Sentry from "@sentry/nextjs";
import { baseSentryOptions } from "@/lib/observability/sentry-options";

/**
 * Monitoramento de erros no servidor (Fase 1 da escala, ADR-0007).
 * Desligado enquanto SENTRY_DSN não estiver definido no ambiente.
 */
export async function register() {
  const dsn = process.env.SENTRY_DSN;
  // Mesmas opções para os runtimes nodejs e edge.
  if (dsn) Sentry.init(baseSentryOptions(dsn));

  // Fase 2d: confere se a conexão do app obedece ao RLS. Só no runtime Node
  // (o banco não roda no edge) e sem `await`: register precisa terminar antes
  // de o servidor atender, e a partida não pode esperar nem depender do banco.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    import("@/lib/db/role-check")
      .then((m) => m.checkDbRoleAtStartup())
      .catch(() => {
        // A conferência é só um aviso: nunca impede a partida.
      });
  }
}

// Erros de Server Components, Route Handlers, Server Actions e proxy.
// Sem Sentry.init, a chamada não envia nada.
export const onRequestError = Sentry.captureRequestError;
