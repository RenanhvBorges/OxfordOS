import "server-only";
import { tenantDb } from "@/lib/tenant-context";
import { agentClients, agentRuns, clients, agentSchedules, aiAgents, aiProviders, type AiProviderKind } from "@/db/schema";
import { and, desc, eq, gte, inArray, isNotNull, min, sql } from "drizzle-orm";
import { MAX_INSTRUCTIONS } from "./meta";
import { isSelectableTool } from "./tools/catalog";
import { ACTION_LIMIT_BOUNDS, DEFAULT_ACTION_LIMITS, isActionKey, type ActionLimits } from "./actions/catalog";
import type { CurrentUser } from "@/lib/session";
import { visibleClientIdsFor } from "@/lib/scope";
import { isColorKey, isValidSeed, randomColorKey, randomSeed, resolveAppearance } from "./appearance";

/**
 * Agentes de IA: pessoais do PM dono (PRD §12). Toda leitura e escrita filtra
 * por `ownerId`, então ninguém vê ou altera o agente de outra pessoa.
 */

/** Chamadas de colegas (não donos) por dia, por agente, quando o dono não definiu outro valor. */
export const DEFAULT_TEAM_RUNS_PER_DAY = 30;

export interface AgentLimits {
  /** Execuções por dia do próprio dono (teste, chat privado, agendamentos); null = sem limite. */
  maxRunsPerDay: number | null;
  /** Chamadas de colegas nos chats da equipe por dia. Cota à parte: não consome a do dono. */
  maxTeamRunsPerDay: number;
  /** Travas das ações nas plataformas (simulação, limites por execução/dia, variação de orçamento). */
  actions: ActionLimits;
}

function boundedInt(v: unknown, b: { min: number; max: number }, fallback: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= b.min && n <= b.max ? n : fallback;
}

function parseActionLimits(raw: unknown): ActionLimits {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_ACTION_LIMITS;
  return {
    // Só desliga a simulação se estiver explicitamente false.
    simulate: o.simulate !== false,
    maxActionsPerRun: boundedInt(o.maxActionsPerRun, ACTION_LIMIT_BOUNDS.maxActionsPerRun, d.maxActionsPerRun),
    maxActionsPerDay: boundedInt(o.maxActionsPerDay, ACTION_LIMIT_BOUNDS.maxActionsPerDay, d.maxActionsPerDay),
    maxBudgetChangePct: boundedInt(o.maxBudgetChangePct, ACTION_LIMIT_BOUNDS.maxBudgetChangePct, d.maxBudgetChangePct),
  };
}

function posInt(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function parseLimits(raw: unknown): AgentLimits {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    maxRunsPerDay: posInt(obj.maxRunsPerDay),
    maxTeamRunsPerDay: posInt(obj.maxTeamRunsPerDay) ?? DEFAULT_TEAM_RUNS_PER_DAY,
    actions: parseActionLimits(obj.actions),
  };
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
  /** Identidade visual já resolvida (agentes antigos derivam do id). */
  seed: string;
  color: string;
  limits: AgentLimits;
  isActive: boolean;
  /** Pode ser chamado com @ nos chats da equipe. */
  teamChat: boolean;
  /** Chaves do catálogo de ferramentas habilitadas. */
  tools: string[];
  /** Ações de escrita habilitadas (pausar, ativar, orcamento). */
  allowedActions: string[];
  /** Clientes vinculados (o agente só atua neles). */
  clientIds: string[];
  updatedAt: string;
}

// Multi-tenant: todas as funções rodam na organização do usuário logado (tenantDb) e
// filtram organization_id explicitamente; o dono continua sendo o filtro de acesso.
async function selectAgents(ownerId: string, id?: string): Promise<AgentDTO[]> {
  const { rows, links } = await tenantDb(async (tx, orgId) => {
    const own = and(eq(aiAgents.organizationId, orgId), eq(aiAgents.ownerId, ownerId));
    const rows = await tx
      .select({ agent: aiAgents, providerLabel: aiProviders.label, providerKind: aiProviders.provider })
      .from(aiAgents)
      .leftJoin(aiProviders, and(eq(aiProviders.id, aiAgents.providerId), eq(aiProviders.organizationId, orgId)))
      .where(id ? and(own, eq(aiAgents.id, id)) : own)
      .orderBy(desc(aiAgents.updatedAt));
    const links = rows.length
      ? await tx
          .select({ agentId: agentClients.agentId, clientId: agentClients.clientId })
          .from(agentClients)
          .where(and(eq(agentClients.organizationId, orgId), inArray(agentClients.agentId, rows.map((r) => r.agent.id))))
      : [];
    return { rows, links };
  });
  return rows.map((r) => ({
    ...resolveAppearance({ id: r.agent.id, avatarSeed: r.agent.avatarSeed, color: r.agent.color }),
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
    teamChat: r.agent.teamChat,
    tools: r.agent.tools ?? [],
    allowedActions: r.agent.allowedActions ?? [],
    clientIds: links.filter((l) => l.agentId === r.agent.id).map((l) => l.clientId),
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
  maxTeamRunsPerDay: string;
  isActive: boolean;
  teamChat: boolean;
  avatarSeed: string;
  color: string;
  tools: string[];
  clientIds: string[];
  allowedActions: string[];
  simulate: boolean;
  maxActionsPerRun: string;
  maxActionsPerDay: string;
  maxBudgetChangePct: string;
}

type Validated =
  | { ok: true; values: Omit<typeof aiAgents.$inferInsert, "ownerId">; clientIds: string[] }
  | { ok: false; error: string };

async function validate(owner: CurrentUser, input: AgentInput, currentClientIds: string[] = []): Promise<Validated> {
  const ownerId = owner.id;
  const name = input.name.trim();
  const instructions = input.instructions.trim();
  const personality = input.personality.trim();
  const model = input.model.trim();
  if (!name || name.length > 80) return { ok: false, error: "Dê um nome de até 80 caracteres." };
  if (!instructions) return { ok: false, error: "Escreva as instruções do agente." };
  if (instructions.length > MAX_INSTRUCTIONS || personality.length > MAX_INSTRUCTIONS) {
    return { ok: false, error: `Instruções e personalidade: até ${MAX_INSTRUCTIONS} caracteres.` };
  }
  if (!model || model.length > 100) return { ok: false, error: "Escolha o modelo." };
  if (input.color && !isColorKey(input.color)) return { ok: false, error: "Cor inválida." };
  if (input.avatarSeed && !isValidSeed(input.avatarSeed)) return { ok: false, error: "Avatar inválido." };

  let providerId: string | null = null;
  if (input.providerId) {
    const providerKey = input.providerId;
    const [p] = await tenantDb((tx, orgId) =>
      tx
        .select({ id: aiProviders.id })
        .from(aiProviders)
        .where(and(eq(aiProviders.organizationId, orgId), eq(aiProviders.id, providerKey), eq(aiProviders.ownerId, ownerId)))
        .limit(1),
    );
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

  const rawTeam = input.maxTeamRunsPerDay.trim();
  let maxTeamRunsPerDay = DEFAULT_TEAM_RUNS_PER_DAY;
  if (rawTeam) {
    const n = Number(rawTeam);
    if (!Number.isInteger(n) || n < 1 || n > 10_000) {
      return { ok: false, error: "Chamadas da equipe por dia: número inteiro de 1 a 10000, ou vazio." };
    }
    maxTeamRunsPerDay = n;
  }

  const tools = [...new Set(input.tools)];
  if (tools.length > 20 || tools.some((k) => typeof k !== "string" || !isSelectableTool(k))) {
    return { ok: false, error: "Ferramenta inválida." };
  }
  const allowedActions = [...new Set(input.allowedActions)];
  if (allowedActions.some((k) => !isActionKey(k))) return { ok: false, error: "Ação inválida." };
  const actions: ActionLimits = { ...DEFAULT_ACTION_LIMITS, simulate: input.simulate !== false };
  for (const [field, label] of [
    ["maxActionsPerRun", "Ações por execução"],
    ["maxActionsPerDay", "Ações por dia"],
    ["maxBudgetChangePct", "Variação máxima do orçamento (%)"],
  ] as const) {
    const raw = input[field].trim();
    if (!raw) continue;
    const b = ACTION_LIMIT_BOUNDS[field];
    const n = Number(raw);
    if (!Number.isInteger(n) || n < b.min || n > b.max) return { ok: false, error: `${label}: inteiro de ${b.min} a ${b.max}.` };
    actions[field] = n;
  }
  const clientIds = [...new Set(input.clientIds)];
  if (clientIds.length > 200 || clientIds.some((c) => typeof c !== "string")) {
    return { ok: false, error: "Clientes inválidos." };
  }
  if (clientIds.length) {
    // Só pode vincular clientes que o dono enxerga (vínculos antigos que ele manteve são preservados).
    const visible = await visibleClientIdsFor(owner);
    const bad = clientIds.filter((c) => !currentClientIds.includes(c) && visible !== "all" && !visible.includes(c));
    if (bad.length) return { ok: false, error: "Você não tem acesso a um dos clientes escolhidos." };
    const found = await tenantDb((tx, orgId) =>
      tx.select({ id: clients.id }).from(clients).where(and(eq(clients.organizationId, orgId), inArray(clients.id, clientIds))),
    );
    if (found.length !== clientIds.length) return { ok: false, error: "Cliente não encontrado." };
  }

  return {
    ok: true,
    clientIds,
    values: {
      tools,
      name,
      instructions,
      personality: personality || null,
      providerId,
      model,
      allowedActions,
      limits: { maxRunsPerDay, maxTeamRunsPerDay, actions } satisfies AgentLimits,
      avatarSeed: input.avatarSeed || randomSeed(),
      color: input.color || randomColorKey(),
      isActive: input.isActive,
      teamChat: input.teamChat,
    },
  };
}

export async function createAgent(
  owner: CurrentUser,
  input: AgentInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const v = await validate(owner, input);
  if (!v.ok) return v;
  const id = await tenantDb(async (tx, orgId) => {
    const [row] = await tx
      .insert(aiAgents)
      .values({ ...v.values, ownerId: owner.id, organizationId: orgId })
      .returning({ id: aiAgents.id });
    if (v.clientIds.length) {
      await tx
        .insert(agentClients)
        .values(v.clientIds.map((clientId) => ({ agentId: row.id, clientId, organizationId: orgId })));
    }
    return row.id;
  });
  return { ok: true, id };
}

export async function updateAgent(
  owner: CurrentUser,
  id: string,
  input: AgentInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!UUID_RE.test(id)) return { ok: false, error: "Agente não encontrado." };
  const current = await tenantDb((tx, orgId) =>
    tx
      .select({ clientId: agentClients.clientId })
      .from(agentClients)
      .innerJoin(aiAgents, eq(aiAgents.id, agentClients.agentId))
      .where(
        and(
          eq(agentClients.organizationId, orgId),
          eq(aiAgents.organizationId, orgId),
          eq(agentClients.agentId, id),
          eq(aiAgents.ownerId, owner.id),
        ),
      ),
  );
  const v = await validate(owner, input, current.map((c) => c.clientId));
  if (!v.ok) return v;
  return tenantDb(async (tx, orgId) => {
    const res = await tx
      .update(aiAgents)
      .set({ ...v.values, updatedAt: new Date() })
      .where(and(eq(aiAgents.organizationId, orgId), eq(aiAgents.id, id), eq(aiAgents.ownerId, owner.id)))
      .returning({ id: aiAgents.id });
    if (!res.length) return { ok: false as const, error: "Agente não encontrado." };
    await tx.delete(agentClients).where(and(eq(agentClients.organizationId, orgId), eq(agentClients.agentId, id)));
    if (v.clientIds.length) {
      await tx
        .insert(agentClients)
        .values(v.clientIds.map((clientId) => ({ agentId: id, clientId, organizationId: orgId })));
    }
    return { ok: true as const };
  });
}

export async function deleteAgent(
  ownerId: string,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await tenantDb((tx, orgId) =>
    tx
      .delete(aiAgents)
      .where(and(eq(aiAgents.organizationId, orgId), eq(aiAgents.id, id), eq(aiAgents.ownerId, ownerId)))
      .returning({ id: aiAgents.id }),
  );
  return res.length ? { ok: true } : { ok: false, error: "Agente não encontrado." };
}

// ---------------------------------------------------------------------------
// Estatísticas para os cards da lista
// ---------------------------------------------------------------------------

export interface AgentStats {
  lastRunAt: string | null;
  lastRunStatus: string | null;
  runs7d: number;
  nextRunAt: string | null;
  schedules: number;
}

export async function getAgentStats(ownerId: string): Promise<Map<string, AgentStats>> {
  const map = new Map<string, AgentStats>();
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const data = await tenantDb(async (tx, orgId) => {
    const ids = (
      await tx
        .select({ id: aiAgents.id })
        .from(aiAgents)
        .where(and(eq(aiAgents.organizationId, orgId), eq(aiAgents.ownerId, ownerId)))
    ).map((r) => r.id);
    if (ids.length === 0) return null;
    // Sequencial: uma transação usa uma conexão só.
    const last = await tx
      .selectDistinctOn([agentRuns.agentId], {
        agentId: agentRuns.agentId,
        startedAt: agentRuns.startedAt,
        status: agentRuns.status,
      })
      .from(agentRuns)
      .where(and(eq(agentRuns.organizationId, orgId), inArray(agentRuns.agentId, ids)))
      .orderBy(agentRuns.agentId, desc(agentRuns.startedAt));
    const counts = await tx
      .select({ agentId: agentRuns.agentId, n: sql<number>`count(*)::int` })
      .from(agentRuns)
      .where(and(eq(agentRuns.organizationId, orgId), inArray(agentRuns.agentId, ids), gte(agentRuns.startedAt, since)))
      .groupBy(agentRuns.agentId);
    const next = await tx
      .select({ agentId: agentSchedules.agentId, at: min(agentSchedules.nextRunAt) })
      .from(agentSchedules)
      .where(
        and(
          eq(agentSchedules.organizationId, orgId),
          inArray(agentSchedules.agentId, ids),
          eq(agentSchedules.enabled, true),
          isNotNull(agentSchedules.nextRunAt),
        ),
      )
      .groupBy(agentSchedules.agentId);
    const scheds = await tx
      .select({ agentId: agentSchedules.agentId, n: sql<number>`count(*)::int` })
      .from(agentSchedules)
      .where(and(eq(agentSchedules.organizationId, orgId), inArray(agentSchedules.agentId, ids)))
      .groupBy(agentSchedules.agentId);
    return { ids, last, counts, next, scheds };
  });
  if (!data) return map;
  const { ids, last, counts, next, scheds } = data;
  for (const id of ids) map.set(id, { lastRunAt: null, lastRunStatus: null, runs7d: 0, nextRunAt: null, schedules: 0 });
  last.forEach((r) => Object.assign(map.get(r.agentId)!, { lastRunAt: r.startedAt.toISOString(), lastRunStatus: r.status }));
  counts.forEach((r) => (map.get(r.agentId)!.runs7d = r.n));
  next.forEach((r) => (map.get(r.agentId)!.nextRunAt = r.at ? r.at.toISOString() : null));
  scheds.forEach((r) => (map.get(r.agentId)!.schedules = r.n));
  return map;
}

/** Nome e aparência de agentes do dono (para listas fora do módulo, ex: notificações). */
export async function getAgentLooks(
  ownerId: string,
  ids: string[],
): Promise<Map<string, { name: string; seed: string; color: string }>> {
  const map = new Map<string, { name: string; seed: string; color: string }>();
  if (ids.length === 0) return map;
  const rows = await tenantDb((tx, orgId) =>
    tx
      .select({ id: aiAgents.id, name: aiAgents.name, avatarSeed: aiAgents.avatarSeed, color: aiAgents.color })
      .from(aiAgents)
      .where(and(eq(aiAgents.organizationId, orgId), eq(aiAgents.ownerId, ownerId), inArray(aiAgents.id, ids))),
  );
  for (const r of rows) {
    map.set(r.id, { name: r.name, ...resolveAppearance({ id: r.id, avatarSeed: r.avatarSeed, color: r.color }) });
  }
  return map;
}
