/**
 * Validações de entrada compartilhadas pelas server actions. Server actions
 * são endpoints públicos: qualquer campo pode chegar forjado, então enums,
 * tamanhos e URLs são checados no servidor, não só no formulário.
 */

/** Limites de tamanho por tipo de campo (caracteres). */
export const LIMITS = {
  title: 200,
  name: 120,
  email: 254,
  short: 200,
  long: 10_000,
  comment: 2_000,
  url: 2_000,
} as const;

/** Primeiro campo que passou do limite, para mensagem de erro, ou null. */
export function firstTooLong(
  fields: Record<string, { value: string | null | undefined; max: number }>,
): string | null {
  for (const [label, { value, max }] of Object.entries(fields)) {
    if (value && value.length > max) return label;
  }
  return null;
}

export function isOneOf<T extends string>(
  value: string,
  allowed: readonly T[],
): value is T {
  return (allowed as readonly string[]).includes(value);
}

/**
 * Aceita só URLs https absolutas (links do Drive, Figma, Canva etc.). Barra
 * javascript:, data:, http: e endereços malformados. Devolve a URL
 * normalizada ou null.
 */
export function safeHttpsUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.length > LIMITS.url) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    if (url.username || url.password) return null; // https://banco.com@golpe.com
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Destino seguro para redirecionar depois do login: só caminhos internos.
 * Barra "//golpe.com" e "/\\golpe.com" (que o navegador trata como externos).
 */
export function safeInternalPath(raw: string | null | undefined, fallback = "/"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return fallback;
  }
  return raw;
}
