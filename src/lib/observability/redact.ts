/**
 * Remoção de dados sensíveis antes de qualquer log ou envio ao Sentry.
 *
 * Regra do projeto: nunca registrar segredos (tokens, chaves, senhas,
 * cookies) nem dados pessoais (e-mail). Usuário é identificado só por id.
 * Módulo puro (sem dependências) para servir ao servidor e ao navegador.
 */

export const REDACTED = "[removido]";

/** Nomes de campo cujo valor nunca sai do processo. */
const SENSITIVE_KEY =
  /(token|secret|segredo|password|senha|passwd|authorization|cookie|api[_-]?key|apikey|credential|credencial|private[_-]?key|signature|assinatura|e-?mail|dsn)/i;

/** Padrões sensíveis dentro de texto livre (mensagens de erro, URLs). */
const TEXT_PATTERNS: [RegExp, string][] = [
  // Erro de query do Drizzle ("Failed query: …\nparams: …"): os parâmetros
  // carregam dados de clientes (textos, nomes, valores cifrados). A pilha que
  // vem depois ("\n    at …") é preservada.
  [/\nparams: [\s\S]*?(?=\n\s+at |$)/g, `\nparams: ${REDACTED}`],
  // Tokens no caminho da URL: convite e link de acesso do portal.
  [/(\/(?:convite|portal\/entrar)\/)[^/?#\s"']+/g, `$1${REDACTED}`],
  // access_token=..., fb_exchange_token=..., api_key=..., client_secret=... em URLs/textos
  [/\b(\w*token|api_?key|apikey|key|client_secret|secret|password|code)=([^&\s"']+)/gi, `$1=${REDACTED}`],
  // Mesmos campos em JSON dentro de mensagens de erro de provedores
  [/"(\w*token|api_?key|client_secret|secret|password)"\s*:\s*"[^"]*"/gi, `"$1":"${REDACTED}"`],
  // Chaves soltas com prefixo conhecido: Anthropic/OpenAI (sk-), Google (AIza), Meta (EAA), Shopify (shpat_...)
  [/\b(sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|EAA[0-9A-Za-z]{20,}|shp(?:at|ca|pa|ss)_[0-9a-fA-F]{16,})\b/g, REDACTED],
  // Authorization: Bearer xxx / Basic xxx
  [/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/g, `$1 ${REDACTED}`],
  // e-mails
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[e-mail]"],
];

export function redactText(text: string): string {
  let out = text;
  for (const [re, rep] of TEXT_PATTERNS) out = out.replace(re, rep);
  return out;
}

/** Métricas de uso de IA (inputTokens, maxTokens...) não são segredo. */
const TOKEN_METRIC = /tokens$|token_?count|tokens?_?(used|usados)/i;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY.test(key) && !TOKEN_METRIC.test(key);
}

/**
 * Cópia profunda com campos sensíveis removidos e textos higienizados.
 * Limita profundidade e tamanho para não travar em objetos grandes/cíclicos.
 */
export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value == null) return value;
  if (typeof value === "string") return redactText(value);
  if (typeof value !== "object") return value;
  if (depth > 6) return "[profundo demais]";
  if (seen.has(value)) return "[circular]";
  seen.add(value);

  if (value instanceof Error) return serializeError(value, depth, seen);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1, seen));

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = isSensitiveKey(k) ? REDACTED : redact(v, depth + 1, seen);
  }
  return out;
}

/** Erro → objeto serializável, só com nome, mensagem, código e pilha higienizados. */
export function serializeError(
  err: Error,
  depth = 0,
  seen = new WeakSet<object>(),
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    name: err.name,
    message: redactText(err.message),
  };
  const code = (err as { code?: unknown }).code;
  if (typeof code === "string" || typeof code === "number") out.code = code;
  if (err.stack) out.stack = redactText(err.stack).split("\n").slice(0, 15).join("\n");
  if (err.cause !== undefined && depth < 3) out.cause = redact(err.cause, depth + 1, seen);
  return out;
}
