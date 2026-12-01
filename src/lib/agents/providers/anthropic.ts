import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { ProviderError, PROVIDER_TIMEOUT_MS, type LlmProvider, type ModelInfo } from "./types";

function client(apiKey: string) {
  return new Anthropic({ apiKey, timeout: PROVIDER_TIMEOUT_MS, maxRetries: 1 });
}

function toProviderError(err: unknown): ProviderError {
  if (err instanceof Anthropic.AuthenticationError) {
    return new ProviderError("Chave da Anthropic inválida ou revogada.");
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return new ProviderError("A chave não tem permissão para este recurso/modelo.");
  }
  if (err instanceof Anthropic.NotFoundError) {
    return new ProviderError("Modelo não encontrado para esta chave.");
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new ProviderError("Limite de uso da Anthropic atingido. Tente mais tarde.");
  }
  if (err instanceof Anthropic.BadRequestError) {
    return new ProviderError(`Requisição recusada pela Anthropic: ${err.message}`);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new ProviderError("Não foi possível falar com a Anthropic (rede/tempo esgotado).");
  }
  if (err instanceof Anthropic.APIError) {
    return new ProviderError(`Erro da Anthropic (${err.status ?? "?"}).`);
  }
  return new ProviderError("Erro inesperado ao chamar a Anthropic.");
}

export const anthropicProvider: LlmProvider = {
  kind: "anthropic",
  label: "Anthropic (Claude)",

  async chat({ apiKey, model, system, messages }) {
    try {
      const res = await client(apiKey).messages.create({
        model,
        max_tokens: 16000,
        system,
        messages,
      });
      if (res.stop_reason === "refusal") {
        throw new ProviderError("O modelo recusou responder a esta mensagem.");
      }
      const text = res.content
        .flatMap((b) => (b.type === "text" ? [b.text] : []))
        .join("\n")
        .trim();
      return {
        text,
        tokensIn: res.usage.input_tokens ?? null,
        tokensOut: res.usage.output_tokens ?? null,
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      throw toProviderError(err);
    }
  },

  async listModels(apiKey) {
    try {
      const models: ModelInfo[] = [];
      for await (const m of client(apiKey).models.list()) {
        // Só a família Claude de texto; a API devolve do mais novo ao mais antigo.
        if (m.id.startsWith("claude-")) models.push({ id: m.id, label: m.display_name || m.id });
      }
      return models;
    } catch (err) {
      throw toProviderError(err);
    }
  },
};
