import type { ErrorEvent, Breadcrumb } from "@sentry/nextjs";
import { redact, redactText, REDACTED } from "./redact";

/**
 * Higiene de eventos do Sentry (servidor e navegador): sem cookies,
 * cabeçalhos de autorização, corpo de requisição, query string nem e-mail.
 * Usuário só com id.
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    const req = event.request;
    delete req.cookies;
    delete req.data;
    if (req.query_string) req.query_string = REDACTED;
    if (req.url) req.url = redactText(req.url.split("?")[0]);
    if (req.headers) {
      const keep: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (/^(user-agent|content-type|accept|x-vercel-id|x-request-id)$/i.test(k)) keep[k] = v;
      }
      req.headers = keep;
    }
  }
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  if (event.message) event.message = redactText(event.message);
  if (event.transaction) event.transaction = redactText(event.transaction);
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = redactText(ex.value);
  }
  if (event.extra) event.extra = redact(event.extra) as Record<string, unknown>;
  if (event.contexts) event.contexts = redact(event.contexts) as ErrorEvent["contexts"];
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb).filter((b): b is Breadcrumb => b !== null);
  return event;
}

export function scrubBreadcrumb(b: Breadcrumb): Breadcrumb | null {
  // Texto de console e cliques na UI podem carregar dados de clientes.
  if (b.category === "console" || b.category === "ui.click" || b.category === "ui.input") return null;
  const out = { ...b };
  if (out.message) out.message = redactText(out.message);
  if (out.data) out.data = redact(out.data) as Record<string, unknown>;
  return out;
}

/** Opções comuns a servidor e navegador. */
export function baseSentryOptions(dsn: string) {
  return {
    dsn,
    // Ambiente: o SDK lê sozinho o da Vercel (production/preview).
    sendDefaultPii: false,
    // Só erros. Rastreamento desligado de propósito: custo, e com ele o SDK
    // registra prompts/respostas de IA (dados de clientes). Reavaliar na Fase 7.
    tracesSampleRate: 0,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}
