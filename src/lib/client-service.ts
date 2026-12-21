import "server-only";
import type { TenantTx } from "./db/tenant";
import { withTenant } from "./db/tenant";
import { tenantDb } from "./tenant-context";
import {
  clients,
  clientMembers,
  clientUsers,
  clientIntegrations,
  deliverables,
  approvalLog,
  organizationMembers,
  tasks,
} from "@/db/schema";
import { and, eq, inArray, count } from "drizzle-orm";

/**
 * Define a equipe elencada no cliente (substitui a lista). Os ids vêm do
 * navegador: só entram membros da organização.
 */
export async function setClientTeam(
  organizationId: string,
  clientId: string,
  userIds: string[],
  addedBy: string,
) {
  await withTenant(organizationId, async (tx) => {
    const members =
      userIds.length === 0
        ? []
        : await tx
            .select({ userId: organizationMembers.userId })
            .from(organizationMembers)
            .where(
              and(
                eq(organizationMembers.organizationId, organizationId),
                inArray(organizationMembers.userId, userIds),
              ),
            );
    await tx
      .delete(clientMembers)
      .where(
        and(eq(clientMembers.organizationId, organizationId), eq(clientMembers.clientId, clientId)),
      );
    if (members.length > 0) {
      await tx
        .insert(clientMembers)
        .values(members.map(({ userId }) => ({ organizationId, clientId, userId, addedBy })));
    }
  });
}

export interface ClientDeletionSummary {
  tasks: number;
  deliverables: number;
  /** Decisões de aprovação no log imutável: se > 0, o cliente não pode ser excluído. */
  decisions: number;
  contacts: number;
  integrations: number;
}

/** Tarefas do cliente + subtarefas de tarefas do cliente (ids). */
async function clientTaskIds(clientId: string, runner: Pick<TenantTx, "select">) {
  const top = await runner
    .select({ id: tasks.id })
    .from(tasks)
    .where(eq(tasks.clientId, clientId));
  const topIds = top.map((t) => t.id);
  const subs = topIds.length
    ? await runner
        .select({ id: tasks.id })
        .from(tasks)
        .where(inArray(tasks.parentTaskId, topIds))
    : [];
  return new Set([...topIds, ...subs.map((s) => s.id)]);
}

/** O que será apagado junto com o cliente (para a tela de confirmação). */
export async function clientDeletionSummary(
  clientId: string,
): Promise<ClientDeletionSummary> {
  const [taskIds, [d], [dec], [c], [i]] = await tenantDb((tx) => Promise.all([
    clientTaskIds(clientId, tx),
    tx.select({ n: count() }).from(deliverables).where(eq(deliverables.clientId, clientId)),
    tx
      .select({ n: count() })
      .from(approvalLog)
      .innerJoin(deliverables, eq(approvalLog.deliverableId, deliverables.id))
      .where(eq(deliverables.clientId, clientId)),
    tx.select({ n: count() }).from(clientUsers).where(eq(clientUsers.clientId, clientId)),
    tx
      .select({ n: count() })
      .from(clientIntegrations)
      .where(eq(clientIntegrations.clientId, clientId)),
  ]));
  return {
    tasks: taskIds.size,
    deliverables: d.n,
    decisions: dec.n,
    contacts: c.n,
    integrations: i.n,
  };
}

export const DECISIONS_BLOCK_MESSAGE =
  "Este cliente tem decisões de aprovação registradas. Esse histórico é imutável (auditoria), então o cliente não pode ser excluído — apenas desativado.";

/**
 * Exclui o cliente e tudo que depende dele (tarefas e subtarefas, entregáveis,
 * contatos e acessos do portal, integrações e métricas). Recusa se houver
 * decisões no log de aprovações: ele é imutável (nem a exclusão do cliente
 * pode apagá-lo), então esses clientes só podem ser desativados.
 */
export async function deleteClientCascade(
  clientId: string,
): Promise<{ ok: true; summary: ClientDeletionSummary } | { ok: false; error: string }> {
  try {
    return await tenantDb(async (tx) => {
      const [decisions] = await tx
        .select({ n: count() })
        .from(approvalLog)
        .innerJoin(deliverables, eq(approvalLog.deliverableId, deliverables.id))
        .where(eq(deliverables.clientId, clientId));
      if (decisions.n > 0) {
        return { ok: false as const, error: DECISIONS_BLOCK_MESSAGE };
      }

      const taskIds = [...(await clientTaskIds(clientId, tx))];
      const [[d], [c], [i]] = await Promise.all([
        tx.select({ n: count() }).from(deliverables).where(eq(deliverables.clientId, clientId)),
        tx.select({ n: count() }).from(clientUsers).where(eq(clientUsers.clientId, clientId)),
        tx
          .select({ n: count() })
          .from(clientIntegrations)
          .where(eq(clientIntegrations.clientId, clientId)),
      ]);

      // Subtarefas primeiro (parent_task_id não tem FK), depois o resto.
      if (taskIds.length > 0) {
        await tx.delete(tasks).where(inArray(tasks.id, taskIds));
      }
      // Entregáveis, contatos, sessões, integrações e métricas caem em cascata.
      await tx.delete(clients).where(eq(clients.id, clientId));

      return {
        ok: true as const,
        summary: {
          tasks: taskIds.length,
          deliverables: d.n,
          decisions: 0,
          contacts: c.n,
          integrations: i.n,
        },
      };
    });
  } catch {
    return {
      ok: false,
      error:
        "Não foi possível excluir o cliente (pode ter surgido uma aprovação agora). Atualize a página e tente de novo.",
    };
  }
}
