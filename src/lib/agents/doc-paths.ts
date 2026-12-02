/**
 * Regras de caminho e tamanho dos documentos de cliente. Puro (sem servidor).
 * O caminho vem muitas vezes do modelo: é tratado como entrada não confiável.
 */

/** Diretrizes publicadas: só pessoas gravam. */
export const DIRECTIVES_PATH = "diretrizes.md";
/** Rascunho das diretrizes: agentes propõem aqui; o PM publica. */
export const DIRECTIVES_DRAFT_PATH = "diretrizes.rascunho.md";

export const MAX_DOC_CHARS = 100_000;
export const MAX_DOCS_PER_CLIENT = 300;
export const MAX_VERSIONS_PER_DOC = 50;
export const MAX_MEMORY_CHARS = 8_000;

const PATH_RE = /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*){0,3}$/;

/** Devolve o caminho normalizado ou uma mensagem de erro. */
export function checkDocPath(raw: unknown): { ok: true; path: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: "Informe o caminho do documento." };
  const path = raw.trim().toLowerCase();
  if (!path || path.length > 120) return { ok: false, error: "O caminho deve ter de 1 a 120 caracteres." };
  if (!PATH_RE.test(path) || path.includes("..")) {
    return {
      ok: false,
      error:
        "Caminho inválido. Use letras minúsculas, números, '.', '-', '_' e até 3 pastas separadas por '/' " +
        "(ex: dados/2026-12-02.json).",
    };
  }
  return { ok: true, path };
}

export function isReservedPath(path: string): boolean {
  return path === DIRECTIVES_PATH || path === DIRECTIVES_DRAFT_PATH;
}
