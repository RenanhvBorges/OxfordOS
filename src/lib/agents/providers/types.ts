import type { AiProviderKind } from "@/db/schema";

/**
 * Contrato comum dos provedores de IA. Cada provedor (Anthropic, OpenAI...)
 * tem um adaptador que traduz para o SDK oficial dele. O resto do sistema só
 * conhece esta interface, então trocar ou somar provedores não mexe no resto.
 */

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  apiKey: string;
  model: string;
  /** Instruções do agente (prompt + personalidade). */
  system: string;
  messages: ChatTurn[];
}

export interface ChatResult {
  text: string;
  tokensIn: number | null;
  tokensOut: number | null;
}

export interface LlmProvider {
  kind: AiProviderKind;
  label: string;
  /** Envia a conversa e devolve a resposta em texto. Lança ProviderError. */
  chat(req: ChatRequest): Promise<ChatResult>;
  /** Lista os modelos disponíveis para a chave (também serve de teste da chave). */
  listModels(apiKey: string): Promise<string[]>;
}

/** Erro legível para mostrar ao usuário (sem detalhes internos nem a chave). */
export class ProviderError extends Error {}

/** Tempo máximo de uma chamada ao provedor (ms). */
export const PROVIDER_TIMEOUT_MS = 90_000;
