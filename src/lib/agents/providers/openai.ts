import "server-only";
import OpenAI from "openai";
import { ProviderError, PROVIDER_TIMEOUT_MS, type LlmProvider } from "./types";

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
      const ids: string[] = [];
      for await (const m of client(apiKey).models.list()) ids.push(m.id);
      return ids.sort();
    } catch (err) {
      throw toProviderError(err);
    }
  },
};
