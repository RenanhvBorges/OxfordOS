import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { ProviderError, PROVIDER_TIMEOUT_MS, type ChatWithToolsResult, type LlmProvider, type ModelInfo } from "./types";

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

  async chatWithTools({ apiKey, model, system, messages, tools, runTool, maxSteps, deadline }) {
    const c = client(apiKey);
    const toolDefs: Anthropic.Tool[] = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters as Anthropic.Tool["input_schema"],
    }));
    const convo: Anthropic.MessageParam[] = messages.map((m) => ({ role: m.role, content: m.content }));
    let tokensIn = 0;
    let tokensOut = 0;
    let texts: string[] = [];
    let steps = 0;
    try {
      for (let i = 0; i < maxSteps; i++) {
        const remaining = deadline - Date.now();
        if (remaining < 3_000) {
          return { text: texts.join("\n").trim(), tokensIn, tokensOut, steps, stoppedBy: "tempo" };
        }
        const lastStep = i === maxSteps - 1;
        const res = await c.messages.create(
          {
            model,
            max_tokens: 16000,
            system,
            messages: convo,
            tools: toolDefs,
            // No último passo o modelo não pode pedir outra ferramenta: precisa responder.
            ...(lastStep ? { tool_choice: { type: "none" as const } } : {}),
          },
          { timeout: Math.min(PROVIDER_TIMEOUT_MS, remaining) },
        );
        steps++;
        tokensIn += res.usage.input_tokens ?? 0;
        tokensOut += res.usage.output_tokens ?? 0;
        if (res.stop_reason === "refusal") throw new ProviderError("O modelo recusou responder a esta mensagem.");
        const text = res.content
          .flatMap((b) => (b.type === "text" ? [b.text] : []))
          .join("\n")
          .trim();
        if (text) texts.push(text);

        const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
        if (res.stop_reason !== "tool_use" || calls.length === 0) {
          if (res.stop_reason === "max_tokens" && calls.length > 0) {
            throw new ProviderError("A resposta do modelo foi cortada pelo limite de tamanho.");
          }
          return { text: text || texts.join("\n").trim(), tokensIn, tokensOut, steps, stoppedBy: null };
        }
        // Executa as ferramentas pedidas, uma por vez, e devolve todos os resultados juntos.
        convo.push({ role: "assistant", content: res.content });
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const call of calls) {
          const out = await runTool(call.name, call.input);
          results.push({ type: "tool_result", tool_use_id: call.id, content: out.output, is_error: !out.ok });
        }
        convo.push({ role: "user", content: results });
        // Só o texto do passo final vale como resposta; o das etapas intermediárias não se repete.
        texts = [];
      }
      return { text: texts.join("\n").trim(), tokensIn, tokensOut, steps, stoppedBy: "passos" };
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
