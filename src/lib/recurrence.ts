import { withTenant, type TenantTx } from "./db/tenant";
import { listOperatingOrgIds } from "./org-members";
import { tasks, taskActivity, type Recurrence } from "@/db/schema";
import { and, eq, isNull, ne, max } from "drizzle-orm";
import { nextDue } from "./tasks";
import { log } from "@/lib/log";

/**
 * Motor de recorrência (decisão D6).
 *
 * Uma tarefa-modelo é uma tarefa com `recurrence != nenhuma` e sem
 * `recurrenceParentId`. As ocorrências geradas apontam para o modelo via
 * `recurrenceParentId` e têm `recurrence = nenhuma`.
 *
 * A cada execução, para cada série, geramos todas as ocorrências cujo prazo
 * cai até `agora + leadDays`. Isso faz o backfill de ocorrências atrasadas
 * (elas acumulam, ficam visíveis, não somem) e adianta a próxima em ~leadDays.
 */
export async function materializeRecurrences(
  leadDays = 1,
  capPerSeries = 60,
): Promise<{ created: number; series: number; failedOrgs: number }> {
  const total = { created: 0, series: 0, failedOrgs: 0 };
  // Cada organização na sua transação: uma falha não afeta as outras.
  const orgIds = await listOperatingOrgIds();
  if (orgIds.length === 0) log.warn("recorrência: nenhuma organização em operação");
  for (const orgId of orgIds) {
    try {
      const r = await withTenant(orgId, (tx) => materializeForOrg(tx, orgId, leadDays, capPerSeries));
      total.created += r.created;
      total.series += r.series;
    } catch (err) {
      total.failedOrgs++;
      log.error("Recorrência falhou para uma organização", { err, orgId });
    }
  }
  return total;
}

async function materializeForOrg(
  tx: TenantTx,
  orgId: string,
  leadDays: number,
  capPerSeries: number,
): Promise<{ created: number; series: number }> {
  const now = new Date();
  const horizon = new Date(now.getTime() + leadDays * 24 * 60 * 60 * 1000);

  // Modelos de recorrência (séries).
  const templates = await tx
    .select()
    .from(tasks)
    // Filtro explícito por organização: não depende só do RLS.
    .where(
      and(
        eq(tasks.organizationId, orgId),
        ne(tasks.recurrence, "nenhuma"),
        isNull(tasks.parentTaskId),
      ),
    );

  let created = 0;
  let seriesTouched = 0;

  for (const tpl of templates) {
    if (!tpl.dueDate) continue; // sem âncora de prazo, não há como agendar

    // Último prazo já existente na série (modelo + ocorrências).
    const [{ latest }] = await tx
      .select({ latest: max(tasks.dueDate) })
      .from(tasks)
      .where(eq(tasks.recurrenceParentId, tpl.id));

    let cursor = latest && latest > tpl.dueDate ? latest : tpl.dueDate;
    let generatedForSeries = 0;

    while (generatedForSeries < capPerSeries) {
      const due = nextDue(cursor, tpl.recurrence as Recurrence);
      if (due > horizon) break;

      const [instance] = await tx
        .insert(tasks)
        .values({
          organizationId: tpl.organizationId,
          title: tpl.title,
          description: tpl.description,
          objective: tpl.objective,
          assigneeId: tpl.assigneeId,
          assigneeAgentId: tpl.assigneeAgentId,
          createdBy: tpl.createdBy,
          clientId: tpl.clientId,
          area: tpl.area,
          platform: tpl.platform,
          briefing: tpl.briefing,
          budget: tpl.budget,
          requiresClientApproval: tpl.requiresClientApproval,
          status: "a_fazer",
          recurrence: "nenhuma",
          recurrenceParentId: tpl.id,
          // Mantém a mesma duração do modelo (início → prazo).
          startDate: tpl.startDate
            ? new Date(due.getTime() - (tpl.dueDate!.getTime() - tpl.startDate.getTime()))
            : null,
          dueDate: due,
        })
        // Outra execução já criou esta ocorrência: segue para a próxima.
        .onConflictDoNothing()
        .returning();
      cursor = due;
      if (!instance) continue;

      await tx.insert(taskActivity).values({
        organizationId: tpl.organizationId,
        taskId: instance.id,
        userId: tpl.createdBy,
        action: "criou",
        detail: "Instância recorrente gerada automaticamente",
      });

      created++;
      generatedForSeries++;
    }

    if (generatedForSeries > 0) seriesTouched++;
  }

  return { created, series: seriesTouched };
}

// Última execução nesta instância do servidor (gatilho preguiçoso abaixo).
let lastRunAt = 0;
const MIN_INTERVAL_MS = 30 * 60 * 1000;

/**
 * Gera as ocorrências pendentes no máximo a cada 30 min por instância. É
 * chamado (em segundo plano) quando alguém da equipe usa o sistema — dispensa
 * agendador externo. Duplicatas entre instâncias são barradas pelo índice
 * único (série, prazo).
 */
export async function materializeRecurrencesIfDue() {
  const now = Date.now();
  if (now - lastRunAt < MIN_INTERVAL_MS) return;
  lastRunAt = now;
  try {
    const r = await materializeRecurrences();
    if (r.failedOrgs > 0) lastRunAt = 0; // alguma org falhou: tenta de novo na próxima navegação
  } catch (err) {
    lastRunAt = 0; // tenta de novo na próxima navegação
    log.error("Recorrência falhou", { err });
  }
}
