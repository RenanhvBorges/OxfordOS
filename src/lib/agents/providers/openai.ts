import "server-only";
import OpenAI from "openai";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";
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

  async chatWithTools({ apiKey, model, system, messages, tools, runTool, maxSteps, deadline }) {
    const c = client(apiKey);
    const toolDefs = tools.map((t) => ({
      type: "function" as const,
      name: t.name,
      description: t.description,
      parameters: t.parameters,
      strict: false,
    }));
    // Mantém todos os itens de saída em ordem (inclusive raciocínio), como a API exige para continuar.
    const input: OpenAI.Responses.ResponseInputItem[] = messages.map((m) => ({ role: m.role, content: m.content }));
    let tokensIn = 0;
    let tokensOut = 0;
    let steps = 0;
    try {
      for (let i = 0; i < maxSteps; i++) {
        const remaining = deadline - Date.now();
        if (remaining < 3_000) return { text: "", tokensIn, tokensOut, steps, stoppedBy: "tempo" };
        const lastStep = i === maxSteps - 1;
        const res = await c.responses.create(
          {
            model,
            instructions: system,
            input,
            tools: toolDefs,
            // No último passo o modelo não pode pedir outra ferramenta: precisa responder.
            tool_choice: lastStep ? "none" : "auto",
          },
          { timeout: Math.min(PROVIDER_TIMEOUT_MS, remaining) },
        );
        steps++;
        tokensIn += res.usage?.input_tokens ?? 0;
        tokensOut += res.usage?.output_tokens ?? 0;

        const calls = res.output.filter((o): o is OpenAI.Responses.ResponseFunctionToolCall => o.type === "function_call");
        if (calls.length === 0) {
          return { text: (res.output_text ?? "").trim(), tokensIn, tokensOut, steps, stoppedBy: null };
        }
        input.push(...toResponseInputItems(res.output));
        for (const call of calls) {
          let args: unknown;
          let parsed = true;
          try {
            args = call.arguments ? JSON.parse(call.arguments) : {};
          } catch {
            parsed = false;
          }
          const out = parsed
            ? await runTool(call.name, args)
            : { ok: false, output: "Argumentos inválidos: o JSON enviado não pôde ser lido." };
          input.push({ type: "function_call_output", call_id: call.call_id, output: out.output });
        }
      }
      return { text: "", tokensIn, tokensOut, steps, stoppedBy: "passos" };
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
