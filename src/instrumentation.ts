import type { Instrumentation } from "next";

/**
 * Registro de erros do servidor (Server Components, actions, route handlers).
 *
 * - Sempre: uma linha JSON no log (aparece em Vercel → Logs, filtrável por
 *   "server_error"), com a agência, a rota e o digest que o usuário vê na
 *   tela de erro — dá para cruzar o relato do usuário com o log.
 * - Opcional: se ERROR_WEBHOOK_URL estiver definida (webhook do Slack ou do
 *   Discord), envia um alerta curto. Útil para saber de falhas em qualquer
 *   agência sem esperar alguém reclamar.
 *
 * Nunca registra cabeçalhos (cookies de sessão) nem tokens da URL.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const message = err instanceof Error ? err.message : String(err);
  const digest =
    typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined;

  const entry = {
    level: "error",
    event: "server_error",
    agency: process.env.AGENCY_SLUG || process.env.VERCEL_PROJECT_PRODUCTION_URL || "local",
    env: process.env.VERCEL_ENV || process.env.NODE_ENV,
    method: request.method,
    path: redactPath(request.path),
    route: context.routePath,
    routeType: context.routeType,
    digest,
    message: message.slice(0, 500),
  };
  console.error(JSON.stringify(entry));

  const webhook = process.env.ERROR_WEBHOOK_URL;
  if (webhook) {
    const text = `🔴 OxfordOS [${entry.agency}/${entry.env}] ${entry.method} ${entry.route}: ${entry.message} (digest ${digest ?? "—"})`;
    try {
      await fetch(webhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // `text` = Slack, `content` = Discord.
        body: JSON.stringify({ text, content: text.slice(0, 1900) }),
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      // Alerta é melhor esforço: nunca derruba a resposta.
    }
  }
};

/** Remove tokens de magic link/convite e a query string do caminho. */
function redactPath(path: string): string {
  return path
    .split("?")[0]
    .replace(/(\/portal\/entrar\/)[^/]+/, "$1[token]")
    .replace(/(\/convite\/)[^/]+/, "$1[token]");
}
