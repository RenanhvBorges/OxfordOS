import type { AiProviderKind } from "@/db/schema";

// Metadados de exibição (sem "server-only": usado também em componentes de cliente).

export const PROVIDER_LABEL: Record<AiProviderKind, string> = {
  anthropic: "Anthropic (Claude)",
  openai: "OpenAI (GPT)",
};

/** Sugestão de modelo ao criar um agente (o usuário pode trocar). */
export const DEFAULT_MODEL: Record<AiProviderKind, string> = {
  anthropic: "claude-opus-5-5",
  openai: "gpt-5.5",
};

/** Lista de reserva do dropdown, usada só quando a API do provedor não responde. */
export const FALLBACK_MODELS: Record<AiProviderKind, { id: string; label: string }[]> = {
  anthropic: [
    { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  ],
  openai: [{ id: "gpt-5.5", label: "gpt-5.5" }],
};

export const MAX_INSTRUCTIONS = 20_000;
export const MAX_TEST_MESSAGE = 8_000;

/** Lista de provedores para seletores (sem importar o schema no navegador). */
export const PROVIDER_KINDS = Object.keys(PROVIDER_LABEL) as AiProviderKind[];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Id mal formado vira "não encontrado" em vez de erro do banco. */
export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}
