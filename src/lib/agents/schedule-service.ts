import "server-only";
import { db } from "@/db";
import { agentSchedules, aiAgents, clients, type ScheduleKind } from "@/db/schema";
import { and, asc, count, eq, sql } from "drizzle-orm";
import { canAccessClient } from "@/lib/scope";
import type { CurrentUser } from "@/lib/session";
import { checkCron, isValidTimezone, localToUtc, utcToLocalInput } from "./cron";
import { MAX_INSTRUCTIONS } from "./meta";

/**
 * Agendamentos dos agentes (como as tarefas agendadas do Claude). Toda
 * operação confere que o agente pertence ao usuário (join com ai_agents).
 * `next_run_at` é sempre um instante UTC e é o que o agendador consulta.
 */

export const MAX_SCHEDULES_PER_AGENT = 20;

export interface ScheduleDTO {
  id: string;
  agentId: string;
  name: string;
  prompt: string;
  kind: ScheduleKind;
  cron: string | null;
  /** Disparo único, no formato do <input type="datetime-local"> (hora local do fuso). */
  runAtLocal: string | null;
  timezone: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  notifyOwner: boolean;
  chatClientId: string | null;
  chatClientName: string | null;
  allowActions: boolean;
}

export interface ScheduleInput {
  name: string;
  prompt: string;
  kind: string;
  cron: string;
  /** "YYYY-MM-DDTHH:mm" na hora local do fuso escolhido. */
  runAtLocal: string;
  timezone: string;
  enabled: boolean;
  notifyOwner: boolean;
  chatClientId: string;
  /** Permite ações nas plataformas nesta execução agendada (só vale se o agente e o servidor também permitirem). */
  allowActions: boolean;
}

type Row = typeof agentSchedules.$inferSelect;

function toDTO(s: Row, chatClientName: string | null): ScheduleDTO {
  return {
    id: s.id,
    agentId: s.agentId,
    name: s.name,
    prompt: s.prompt,
    kind: s.kind as ScheduleKind,
    cron: s.cron,
    runAtLocal: s.runAt ? utcToLocalInput(s.runAt, s.timezone) : null,
    timezone: s.timezone,
    enabled: s.enabled,
    nextRunAt: s.nextRunAt?.toISOString() ?? null,
    lastRunAt: s.lastRunAt?.toISOString() ?? null,
    notifyOwner: s.notifyOwner,
    chatClientId: s.chatClientId,
    chatClientName,
    allowActions: s.allowActions,
  };
}

export async function listSchedules(ownerId: string, agentId: string): Promise<ScheduleDTO[]> {
  const rows = await db
    .select({ s: agentSchedules, clientName: clients.name })
    .from(agentSchedules)
    .innerJoin(aiAgents, eq(aiAgents.id, agentSchedules.agentId))
    .leftJoin(clients, eq(clients.id, agentSchedules.chatClientId))
    .where(and(eq(agentSchedules.agentId, agentId), eq(aiAgents.ownerId, ownerId)))
    .orderBy(asc(agentSchedules.createdAt));
  return rows.map((r) => toDTO(r.s, r.clientName));
}

type Validated =
  | { ok: true; values: Omit<typeof agentSchedules.$inferInsert, "agentId"> }
  | { ok: false; error: string };

async function validate(user: CurrentUser, input: ScheduleInput): Promise<Validated> {
  const name = input.name.trim();
  const prompt = input.prompt.trim();
  if (!name || name.length > 80) return { ok: false, error: "Dê um nome de até 80 caracteres." };
  if (!prompt) return { ok: false, error: "Escreva o que o agente deve fazer a cada execução." };
  if (prompt.length > MAX_INSTRUCTIONS) {
    return { ok: false, error: `O texto pode ter até ${MAX_INSTRUCTIONS} caracteres.` };
  }
  if (!isValidTimezone(input.timezone)) return { ok: false, error: "Fuso horário inválido." };
  const kind: ScheduleKind = input.kind === "uma_vez" ? "uma_vez" : "recorrente";

  let cron: string | null = null;
  let runAt: Date | null = null;
  let nextRunAt: Date | null = null;
  if (kind === "recorrente") {
    cron = input.cron.trim().replace(/\s+/g, " ");
    const check = checkCron(cron, input.timezone);
    if (!check.ok) return check;
    nextRunAt = check.next;
  } else {
    runAt = localToUtc(input.runAtLocal, input.timezone);
    if (!runAt) return { ok: false, error: "Informe a data e a hora da execução." };
    if (runAt.getTime() < Date.now() + 60_000) {
      return { ok: false, error: "A data da execução precisa estar no futuro." };
    }
    nextRunAt = runAt;
  }

  let chatClientId: string | null = null;
  if (input.chatClientId) {
    const [c] = await db
      .select({ id: clients.id, isActive: clients.isActive })
      .from(clients)
      .where(eq(clients.id, input.chatClientId))
      .limit(1);
    if (!c || !c.isActive || !(await canAccessClient(user, c.id))) {
      return { ok: false, error: "Cliente do chat não encontrado ou sem acesso." };
    }
    chatClientId = c.id;
  }

  return {
    ok: true,
    values: {
      name,
      prompt,
      kind,
      cron,
      runAt,
      timezone: input.timezone,
      enabled: input.enabled,
      // Desligado não tem próxima execução; ao religar, é recalculada.
      nextRunAt: input.enabled ? nextRunAt : null,
      notifyOwner: input.notifyOwner,
      chatClientId,
      // Decisão do dono; o registro de ferramentas ainda exige ação habilitada no agente e o interruptor do servidor.
      allowActions: input.allowActions === true,
    },
  };
}

async function ownsAgent(ownerId: string, agentId: string): Promise<boolean> {
  const [a] = await db
    .select({ id: aiAgents.id })
    .from(aiAgents)
    .where(and(eq(aiAgents.id, agentId), eq(aiAgents.ownerId, ownerId)))
    .limit(1);
  return Boolean(a);
}

type Result = { ok: true } | { ok: false; error: string };

export async function createSchedule(user: CurrentUser, agentId: string, input: ScheduleInput): Promise<Result> {
  if (!(await ownsAgent(user.id, agentId))) return { ok: false, error: "Agente não encontrado." };
  const v = await validate(user, input);
  if (!v.ok) return v;
  // Contagem + inserção sob trava por agente: requisições paralelas não passam do limite.
  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"sched:" + agentId}))`);
    const [{ n }] = await tx
      .select({ n: count() })
      .from(agentSchedules)
      .where(eq(agentSchedules.agentId, agentId));
    if (n >= MAX_SCHEDULES_PER_AGENT) return false;
    await tx.insert(agentSchedules).values({ ...v.values, agentId });
    return true;
  });
  if (!created) {
    return { ok: false, error: `Cada agente pode ter até ${MAX_SCHEDULES_PER_AGENT} agendamentos.` };
  }
  return { ok: true };
}

export async function updateSchedule(user: CurrentUser, scheduleId: string, input: ScheduleInput): Promise<Result> {
  const [row] = await db
    .select({ id: agentSchedules.id })
    .from(agentSchedules)
    .innerJoin(aiAgents, eq(aiAgents.id, agentSchedules.agentId))
    .where(and(eq(agentSchedules.id, scheduleId), eq(aiAgents.ownerId, user.id)))
    .limit(1);
  if (!row) return { ok: false, error: "Agendamento não encontrado." };
  const v = await validate(user, input);
  if (!v.ok) return v;
  await db
    .update(agentSchedules)
    .set({ ...v.values, updatedAt: new Date() })
    .where(eq(agentSchedules.id, scheduleId));
  return { ok: true };
}

export async function setScheduleEnabled(user: CurrentUser, scheduleId: string, enabled: boolean): Promise<Result> {
  const [row] = await db
    .select({ s: agentSchedules })
    .from(agentSchedules)
    .innerJoin(aiAgents, eq(aiAgents.id, agentSchedules.agentId))
    .where(and(eq(agentSchedules.id, scheduleId), eq(aiAgents.ownerId, user.id)))
    .limit(1);
  if (!row) return { ok: false, error: "Agendamento não encontrado." };
  const s = row.s;
  let nextRunAt: Date | null = null;
  if (enabled) {
    if (s.kind === "recorrente" && s.cron) {
      const check = checkCron(s.cron, s.timezone);
      if (!check.ok) return check;
      nextRunAt = check.next;
    } else if (s.runAt && s.runAt.getTime() > Date.now() + 60_000) {
      nextRunAt = s.runAt;
    } else {
      return { ok: false, error: "A data deste agendamento já passou. Edite e escolha uma nova data." };
    }
  }
  await db
    .update(agentSchedules)
    .set({ enabled, nextRunAt, updatedAt: new Date() })
    .where(eq(agentSchedules.id, scheduleId));
  return { ok: true };
}

export async function deleteSchedule(ownerId: string, scheduleId: string): Promise<Result> {
  const [row] = await db
    .select({ id: agentSchedules.id })
    .from(agentSchedules)
    .innerJoin(aiAgents, eq(aiAgents.id, agentSchedules.agentId))
    .where(and(eq(agentSchedules.id, scheduleId), eq(aiAgents.ownerId, ownerId)))
    .limit(1);
  if (!row) return { ok: false, error: "Agendamento não encontrado." };
  await db.delete(agentSchedules).where(eq(agentSchedules.id, scheduleId));
  return { ok: true };
}
