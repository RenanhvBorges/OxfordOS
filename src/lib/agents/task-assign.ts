import "server-only";
import { withTenant } from "@/lib/db/tenant";
import { agentClients, aiAgents } from "@/db/schema";
import { and, asc, eq } from "drizzle-orm";
import { can, type CurrentUser } from "@/lib/session";
import { agentsEnabled } from "./flags";
import { isUuid } from "./meta";

/** Valor do seletor de responsável que representa um agente: "agent:<id>". */
export const AGENT_PREFIX = "agent:";

export function parseAssigneeValue(v: string | null): { userId: string | null; agentId: string | null } {
  if (v && v.startsWith(AGENT_PREFIX)) return { userId: null, agentId: v.slice(AGENT_PREFIX.length) };
  return { userId: v, agentId: null };
}

/** Agentes que o usuário pode escolher como responsável (os próprios, ativos). */
export async function listAssignableAgents(user: CurrentUser): Promise<{ id: string; name: string }[]> {
  if (!agentsEnabled() || !can(user, "agentes.gerenciar")) return [];
  const orgId = user.organizationId;
  return withTenant(orgId, (tx) =>
    tx
      .select({ id: aiAgents.id, name: aiAgents.name })
      .from(aiAgents)
      .where(and(eq(aiAgents.organizationId, orgId), eq(aiAgents.ownerId, user.id), eq(aiAgents.isActive, true)))
      .orderBy(asc(aiAgents.name)),
  );
}

/**
 * Confere se `user` pode pôr este agente como responsável de uma tarefa deste cliente:
 * agentes ligados, permissão, agente próprio e ativo, e vinculado ao cliente da tarefa
 * (sem vínculo o agente não teria onde atuar).
 */
export async function checkAgentAssignee(
  user: CurrentUser,
  agentId: string,
  clientId: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!agentsEnabled()) return { ok: false, error: "Os agentes de IA estão desligados." };
  if (!can(user, "agentes.gerenciar")) return { ok: false, error: "Você não tem permissão para usar agentes." };
  if (!isUuid(agentId)) return { ok: false, error: "Agente não encontrado." };
  const orgId = user.organizationId;
  const [agent] = await withTenant(orgId, (tx) =>
    tx
      .select({ id: aiAgents.id, isActive: aiAgents.isActive })
      .from(aiAgents)
      .where(and(eq(aiAgents.id, agentId), eq(aiAgents.ownerId, user.id), eq(aiAgents.organizationId, orgId)))
      .limit(1),
  );
  if (!agent) return { ok: false, error: "Agente não encontrado." };
  if (!agent.isActive) return { ok: false, error: "O agente está pausado." };
  if (!clientId) return { ok: false, error: "Escolha o cliente da tarefa: o agente só atua em clientes vinculados a ele." };
  const [link] = await withTenant(orgId, (tx) =>
    tx
      .select({ clientId: agentClients.clientId })
      .from(agentClients)
      .where(
        and(
          eq(agentClients.agentId, agentId),
          eq(agentClients.clientId, clientId),
          eq(agentClients.organizationId, orgId),
        ),
      )
      .limit(1),
  );
  if (!link) return { ok: false, error: "Este agente não está vinculado ao cliente da tarefa. Vincule-o na tela do agente." };
  return { ok: true };
}
