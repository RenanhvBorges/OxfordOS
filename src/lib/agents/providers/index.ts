import "server-only";
import type { AiProviderKind } from "@/db/schema";
import type { LlmProvider } from "./types";
import { anthropicProvider } from "./anthropic";
import { openaiProvider } from "./openai";

export * from "./types";

const PROVIDERS: Record<AiProviderKind, LlmProvider> = {
  anthropic: anthropicProvider,
  openai: openaiProvider,
};

export function getProvider(kind: string): LlmProvider {
  const p = PROVIDERS[kind as AiProviderKind];
  if (!p) throw new Error(`Provedor de IA não suportado: ${kind}`);
  return p;
}
