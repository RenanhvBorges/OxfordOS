import "server-only";
import OpenAI from "openai";
import { ProviderError, PROVIDER_TIMEOUT_MS, type LlmProvider, type ModelInfo } from "./types";

function client(apiKey: string) {
  return new OpenAI({ apiKey, timeout: PROVIDER_TIMEOUT_MS, maxRetries: 1 });
}

function toProviderError(err: unknown): ProviderError {
  if (err instanceof OpenAI.AuthenticationError) {
    return new ProviderError("Chave da OpenAI inválida ou revogada.");
  }
  if (err instanceof OpenAI.PermissionDeniedError) {
    return new ProviderError("A chave não tem permissão para este recurso/modelo.");
  }
  if (err instanceof OpenAI.NotFoundError) {
    return new ProviderError("Modelo não encontrado para esta chave.");
  }
  if (err instanceof OpenAI.RateLimitError) {
    return new ProviderError("Limite de uso da OpenAI atingido. Tente mais tarde.");
  }
  if (err instanceof OpenAI.BadRequestError) {
    return new ProviderError(`Requisição recusada pela OpenAI: ${err.message}`);
  }
  if (err instanceof OpenAI.APIConnectionError) {
    return new ProviderError("Não foi possível falar com a OpenAI (rede/tempo esgotado).");
  }
  if (err instanceof OpenAI.APIError) {
    return new ProviderError(`Erro da OpenAI (${err.status ?? "?"}).`);
  }
  return new ProviderError("Erro inesperado ao chamar a OpenAI.");
}

/**
 * A API da OpenAI lista TUDO (embeddings, áudio, imagem, moderação...). Mantém
 * só modelos de texto/chat (família gpt e o1/o3/o4) e tira os de uso específico.
 */
const NOT_TEXT = /(embedding|whisper|tts|transcribe|audio|realtime|image|dall-e|moderation|search|computer-use|instruct|codex|davinci|babbage)/i;
function isTextModel(id: string): boolean {
  return /^(gpt-|chatgpt-|o\d)/i.test(id) && !NOT_TEXT.test(id);
}

export const openaiProvider: LlmProvider = {
  kind: "openai",
  label: "OpenAI (GPT)",

  async chat({ apiKey, model, system, messages }) {
    try {
      // Responses API: `instructions` = prompt do agente; `input` = conversa.
      const res = await client(apiKey).responses.create({
        model,
        instructions: system,
        input: messages.map((m) => ({ role: m.role, content: m.content })),
      });
      return {
        text: (res.output_text ?? "").trim(),
        tokensIn: res.usage?.input_tokens ?? null,
        tokensOut: res.usage?.output_tokens ?? null,
      };
    } catch (err) {
      throw toProviderError(err);
    }
  },

  async listModels(apiKey) {
    try {
      const models: ModelInfo[] = [];
      for await (const m of client(apiKey).models.list()) {
        if (isTextModel(m.id)) models.push({ id: m.id, label: m.id });
      }
      // Mais novos primeiro (ordem alfabética decrescente aproxima isso para a OpenAI).
      return models.sort((a, b) => b.id.localeCompare(a.id));
    } catch (err) {
      throw toProviderError(err);
    }
  },
};
