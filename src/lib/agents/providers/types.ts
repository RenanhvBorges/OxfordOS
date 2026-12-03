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

/** Ferramenta oferecida ao modelo (esquema JSON dos argumentos). */
export interface ToolSpec {
  name: string;
  description: string;
  /** Esquema JSON do objeto de argumentos (`{ type: "object", properties, required }`). */
  parameters: Record<string, unknown>;
}

export interface ToolOutcome {
  ok: boolean;
  /** Texto devolvido ao modelo (já com tamanho limitado por quem chama). */
  output: string;
}

export interface ChatWithToolsRequest extends ChatRequest {
  tools: ToolSpec[];
  /** Executa uma ferramenta. Nunca deve lançar: erros viram `{ ok: false }` para o modelo reagir. */
  runTool: (name: string, input: unknown) => Promise<ToolOutcome>;
  /** Máximo de chamadas ao modelo (o último passo vai sem ferramentas, para forçar a resposta). */
  maxSteps: number;
  /** Instante (ms) a partir do qual nenhum passo novo começa. */
  deadline: number;
}

export interface ChatWithToolsResult extends ChatResult {
  /** Quantas chamadas ao modelo foram feitas. */
  steps: number;
  /** Se o laço parou antes de o modelo terminar sozinho. */
  stoppedBy: "passos" | "tempo" | null;
}

/** Modelo exibido no seletor do agente. */
export interface ModelInfo {
  /** Identificador exato exigido pela API (o usuário não precisa digitá-lo). */
  id: string;
  /** Nome legível para o dropdown. */
  label: string;
}

export interface LlmProvider {
  kind: AiProviderKind;
  label: string;
  /** Envia a conversa e devolve a resposta em texto. Lança ProviderError. */
  chat(req: ChatRequest): Promise<ChatResult>;
  /** Conversa com ferramentas: laço de chamadas até o modelo responder em texto. Lança ProviderError. */
  chatWithTools(req: ChatWithToolsRequest): Promise<ChatWithToolsResult>;
  /** Lista os modelos de TEXTO disponíveis para a chave (também serve de teste da chave). */
  listModels(apiKey: string): Promise<ModelInfo[]>;
}

/** Erro legível para mostrar ao usuário (sem detalhes internos nem a chave). */
export class ProviderError extends Error {}

/** Tempo máximo de uma chamada ao provedor (ms). */
export const PROVIDER_TIMEOUT_MS = 90_000;
