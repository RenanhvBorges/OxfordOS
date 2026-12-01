import "server-only";
import { db } from "@/db";
import { aiAgents, aiProviders, type AiProviderKind } from "@/db/schema";
import { and, desc, eq } from "drizzle-orm";
import { MAX_INSTRUCTIONS } from "./meta";

/**
 * Agentes de IA: pessoais do PM dono (PRD §12). Toda leitura e escrita filtra
 * por `ownerId`, então ninguém vê ou altera o agente de outra pessoa.
 */

export interface AgentLimits {
  /** Execuções por dia; null = sem limite (padrão). */
  maxRunsPerDay: number | null;
}

export function parseLimits(raw: unknown): AgentLimits {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n = Number(obj.maxRunsPerDay);
  return { maxRunsPerDay: Number.isInteger(n) && n > 0 ? n : null };
}

export interface AgentDTO {
  id: string;
  name: string;
  instructions: string;
  personality: string | null;
  providerId: string | null;
  providerLabel: string | null;
  providerKind: AiProviderKind | null;
  model: string;
  limits: AgentLimits;
  isActive: boolean;
  updatedAt: string;
}

async function selectAgents(ownerId: string, id?: string): Promise<AgentDTO[]> {
  const rows = await db
    .select({ agent: aiAgents, providerLabel: aiProviders.label, providerKind: aiProviders.provider })
    .from(aiAgents)
    .leftJoin(aiProviders, eq(aiProviders.id, aiAgents.providerId))
    .where(id ? and(eq(aiAgents.ownerId, ownerId), eq(aiAgents.id, id)) : eq(aiAgents.ownerId, ownerId))
    .orderBy(desc(aiAgents.updatedAt));
  return rows.map((r) => ({
    id: r.agent.id,
    name: r.agent.name,
    instructions: r.agent.instructions,
    personality: r.agent.personality,
    providerId: r.agent.providerId,
    providerLabel: r.providerLabel,
    providerKind: (r.providerKind as AiProviderKind | null) ?? null,
    model: r.agent.model,
    limits: parseLimits(r.agent.limits),
    isActive: r.agent.isActive,
    updatedAt: r.agent.updatedAt.toISOString(),
  }));
}

export function listAgents(ownerId: string): Promise<AgentDTO[]> {
  return selectAgents(ownerId);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getAgent(ownerId: string, id: string): Promise<AgentDTO | null> {
  if (!UUID_RE.test(id)) return null; // id malformado → 404, não erro do banco
  const [agent] = await selectAgents(ownerId, id);
  return agent ?? null;
}

export interface AgentInput {
  name: string;
  instructions: string;
  personality: string;
  providerId: string;
  model: string;
  maxRunsPerDay: string;
  isActive: boolean;
}

type Validated =
  | { ok: true; values: Omit<typeof aiAgents.$inferInsert, "ownerId"> }
  | { ok: false; error: string };

async function validate(ownerId: string, input: AgentInput): Promise<Validated> {
  const name = input.name.trim();
  const instructions = input.instructions.trim();
  const personality = input.personality.trim();
  const model = input.model.trim();
  if (!name || name.length > 80) return { ok: false, error: "Dê um nome de até 80 caracteres." };
  if (!instructions) return { ok: false, error: "Escreva as instruções do agente." };
  if (instructions.length > MAX_INSTRUCTIONS || personality.length > MAX_INSTRUCTIONS) {
    return { ok: false, error: `Instruções e personalidade: até ${MAX_INSTRUCTIONS} caracteres.` };
  }
  if (!model || model.length > 100) return { ok: false, error: "Informe o modelo." };

  let providerId: string | null = null;
  if (input.providerId) {
    const [p] = await db
      .select({ id: aiProviders.id })
      .from(aiProviders)
      .where(and(eq(aiProviders.id, input.providerId), eq(aiProviders.ownerId, ownerId)))
      .limit(1);
    if (!p) return { ok: false, error: "Chave de IA não encontrada." };
    providerId = p.id;
  }

  const raw = input.maxRunsPerDay.trim();
  let maxRunsPerDay: number | null = null;
  if (raw) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 10_000) {
      return { ok: false, error: "Limite de execuções por dia: número inteiro de 1 a 10000, ou vazio." };
    }
    maxRunsPerDay = n;
  }

  return {
    ok: true,
    values: {
      name,
      instructions,
      personality: personality || null,
      providerId,
      model,
      limits: { maxRunsPerDay } satisfies AgentLimits,
      isActive: input.isActive,
    },
  };
}

export async function createAgent(
  ownerId: string,
  input: AgentInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const v = await validate(ownerId, input);
  if (!v.ok) return v;
  const [row] = await db
    .insert(aiAgents)
    .values({ ...v.values, ownerId })
    .returning({ id: aiAgents.id });
  return { ok: true, id: row.id };
}

export async function updateAgent(
  ownerId: string,
  id: string,
  input: AgentInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = await validate(ownerId, input);
  if (!v.ok) return v;
  const res = await db
    .update(aiAgents)
    .set({ ...v.values, updatedAt: new Date() })
    .where(and(eq(aiAgents.id, id), eq(aiAgents.ownerId, ownerId)))
    .returning({ id: aiAgents.id });
  return res.length ? { ok: true } : { ok: false, error: "Agente não encontrado." };
}

export async function deleteAgent(
  ownerId: string,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await db
    .delete(aiAgents)
    .where(and(eq(aiAgents.id, id), eq(aiAgents.ownerId, ownerId)))
    .returning({ id: aiAgents.id });
  return res.length ? { ok: true } : { ok: false, error: "Agente não encontrado." };
}
