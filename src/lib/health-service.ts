import "server-only";
import { tasks, clients, users } from "@/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { tenantDb } from "./tenant-context";
import { OPEN_STATUSES } from "./tasks";

/**
 * Semáforo de saúde por cliente (decisão D9). Visão gerencial AGREGADA —
 * acompanhar resultado, não microgerenciar processo. O detalhe só aparece
 * no drill-down deliberado (clicar no cliente).
 *
 * Regra:
 *  - vermelho: alguma tarefa atrasada ≥ 3 dias, OU aprovação de cliente
 *    parada há > 5 dias.
 *  - amarelo:  alguma tarefa atrasada (< 3 dias), sem os gatilhos de vermelho.
 *  - verde:    nenhuma tarefa atrasada.
 */
export type HealthLight = "verde" | "amarelo" | "vermelho";

const DAY = 24 * 60 * 60 * 1000;
const RED_OVERDUE_DAYS = 3;
const APPROVAL_STALL_DAYS = 5;

export interface ClientHealth {
  clientId: string;
  name: string;
  company: string | null;
  pmName: string | null;
  light: HealthLight;
  openCount: number;
  overdueCount: number;
  worstOverdueDays: number;
  awaitingApproval: number;
  stalledApproval: number;
}

export interface PortfolioSummary {
  clients: ClientHealth[];
  totals: {
    clients: number;
    verde: number;
    amarelo: number;
    vermelho: number;
    openTasks: number;
    overdueTasks: number;
    awaitingApproval: number;
  };
}

const openSet = new Set(OPEN_STATUSES);

/** Saúde agregada da carteira. Se clientIds vier, filtra a esses clientes. */
export async function portfolioHealth(
  clientIds?: string[],
): Promise<PortfolioSummary> {
  // Clientes e tarefas de topo da organização do usuário (uma transação curta;
  // a agregação é em memória).
  const { clientRows, taskRows } = await tenantDb(async (tx, orgId) => {
    const clientRows = await tx
      .select({
        id: clients.id,
        name: clients.name,
        company: clients.company,
        pmName: users.name,
        isActive: clients.isActive,
      })
      .from(clients)
      .leftJoin(users, eq(clients.pmId, users.id))
      .where(eq(clients.organizationId, orgId));
    const taskRows = await tx
      .select({
        clientId: tasks.clientId,
        status: tasks.status,
        dueDate: tasks.dueDate,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .where(and(eq(tasks.organizationId, orgId), isNull(tasks.parentTaskId)));
    return { clientRows, taskRows };
  });

  const scoped = clientRows.filter(
    (c) => c.isActive && (!clientIds || clientIds.includes(c.id)),
  );

  const now = Date.now();
  const byClient = new Map<string, typeof taskRows>();
  for (const t of taskRows) {
    if (!t.clientId) continue;
    const arr = byClient.get(t.clientId) ?? [];
    arr.push(t);
    byClient.set(t.clientId, arr);
  }

  const result: ClientHealth[] = scoped.map((c) => {
    const ts = byClient.get(c.id) ?? [];
    let openCount = 0;
    let overdueCount = 0;
    let worstOverdueDays = 0;
    let awaitingApproval = 0;
    let stalledApproval = 0;

    for (const t of ts) {
      const isOpen = openSet.has(t.status as never);
      if (isOpen) openCount++;

      if (t.status === "em_aprovacao_cliente") {
        awaitingApproval++;
        const ageDays = (now - t.updatedAt.getTime()) / DAY;
        if (ageDays > APPROVAL_STALL_DAYS) stalledApproval++;
      }

      // Aguardando o cliente não conta como atraso da Oxford.
      if (isOpen && t.status !== "aguardando_cliente" && t.dueDate && t.dueDate.getTime() < now) {
        overdueCount++;
        const daysLate = Math.floor((now - t.dueDate.getTime()) / DAY);
        if (daysLate > worstOverdueDays) worstOverdueDays = daysLate;
      }
    }

    let light: HealthLight = "verde";
    if (worstOverdueDays >= RED_OVERDUE_DAYS || stalledApproval > 0) {
      light = "vermelho";
    } else if (overdueCount > 0) {
      light = "amarelo";
    }

    return {
      clientId: c.id,
      name: c.name,
      company: c.company,
      pmName: c.pmName,
      light,
      openCount,
      overdueCount,
      worstOverdueDays,
      awaitingApproval,
      stalledApproval,
    };
  });

  // Ordena por severidade (vermelho → amarelo → verde), depois por atraso.
  const rank: Record<HealthLight, number> = {
    vermelho: 0,
    amarelo: 1,
    verde: 2,
  };
  result.sort(
    (a, b) =>
      rank[a.light] - rank[b.light] ||
      b.worstOverdueDays - a.worstOverdueDays ||
      b.overdueCount - a.overdueCount,
  );

  const totals = {
    clients: result.length,
    verde: result.filter((c) => c.light === "verde").length,
    amarelo: result.filter((c) => c.light === "amarelo").length,
    vermelho: result.filter((c) => c.light === "vermelho").length,
    openTasks: result.reduce((s, c) => s + c.openCount, 0),
    overdueTasks: result.reduce((s, c) => s + c.overdueCount, 0),
    awaitingApproval: result.reduce((s, c) => s + c.awaitingApproval, 0),
  };

  return { clients: result, totals };
}
