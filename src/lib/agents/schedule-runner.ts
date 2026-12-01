import "server-only";
import { db } from "@/db";
import {
  agentRuns,
  agentSchedules,
  aiAgents,
  chatMessages,
  clients,
} from "@/db/schema";
import { and, asc, eq, lte } from "drizzle-orm";
import { notifyUsers } from "@/lib/notification-service";
import { canAccessClient } from "@/lib/scope";
import { loadUserById } from "@/lib/session";
import { MAX_CHAT_BODY } from "@/lib/chat-service";
import { agentsEnabled } from "./access";
import { nextCronRun } from "./cron";
import { resolveProviderKey } from "./provider-service";
import { buildSystem, executeRun, limitMessage, startRun } from "./run-service";

/**
 * Executor dos agendamentos. Fica isolado do resto do sistema: uma falha aqui
 * (provedor fora do ar, chave inválida...) vira registro no log do agente e
 * nunca derruba o endpoint nem outras execuções (PRD §12.4).
 */

/** Quantos agendamentos vencidos uma chamada do cron processa (cabe no tempo da função). */
const BATCH = 3;

type Outcome = { ok: true; runId: string } | { ok: false; error: string };

export async function executeSchedule(
  scheduleId: string,
  opts: { triggeredBy: string | null },
): Promise<Outcome> {
  const [row] = await db
    .select({ s: agentSchedules, agent: aiAgents })
    .from(agentSchedules)
    .innerJoin(aiAgents, eq(aiAgents.id, agentSchedules.agentId))
    .where(eq(agentSchedules.id, scheduleId))
    .limit(1);
  if (!row) return { ok: false, error: "Agendamento não encontrado." };
  const { s: schedule, agent } = row;
  const title = `${agent.name}: ${schedule.name}`;
  const href = `/agentes/${agent.id}?aba=log`;

  const notifyFailure = async (error: string) => {
    if (schedule.notifyOwner) {
      await notifyUsers([agent.ownerId], { kind: "agente", title: `${title} — falhou`, body: error, href }).catch(
        (e) => console.error("[agentes] notificação falhou", e),
      );
    }
  };

  await db.update(agentSchedules).set({ lastRunAt: new Date() }).where(eq(agentSchedules.id, scheduleId));

  const logFailure = async (error: string): Promise<Outcome> => {
    await db.insert(agentRuns).values({
      agentId: agent.id,
      triggeredBy: opts.triggeredBy,
      scheduleId,
      origin: "agendada",
      status: "erro",
      model: agent.model,
      input: schedule.prompt,
      error,
      finishedAt: new Date(),
    });
    await notifyFailure(error);
    return { ok: false, error };
  };

  if (!agent.isActive) return logFailure("O agente está pausado.");
  if (!agent.providerId) return logFailure("O agente não tem chave de IA.");
  const key = await resolveProviderKey(agent.ownerId, agent.providerId);
  if (!key) return logFailure("A chave de IA do agente não foi encontrada ou está ilegível.");

  const run = await startRun({
    agent,
    provider: key.provider,
    origin: "agendada",
    triggeredBy: opts.triggeredBy,
    scheduleId,
    input: schedule.prompt,
  });
  if (!run) {
    // Limite diário: não vira execução (não consumiria o limite de novo), só aviso.
    const error = limitMessage(agent);
    await notifyFailure(error);
    return { ok: false, error };
  }

  const res = await executeRun({
    runId: run.id,
    agent,
    key,
    system: buildSystem(
      agent,
      `Esta é a execução agendada "${schedule.name}", sem ninguém acompanhando em tempo real. ` +
        "Você não tem acesso a ferramentas nem a dados das plataformas. Entregue o resultado final completo.",
    ),
    messages: [{ role: "user", content: schedule.prompt }],
  });
  if (!res.ok) {
    await notifyFailure(res.error);
    return { ok: false, error: res.error };
  }

  // Entregas opcionais; cada uma é isolada, uma falha não afeta as outras.
  if (schedule.notifyOwner) {
    await notifyUsers([agent.ownerId], {
      kind: "agente",
      title,
      body: res.text.slice(0, 200),
      href,
    }).catch((e) => console.error("[agentes] notificação falhou", e));
  }
  if (schedule.chatClientId) {
    await postToClientChat(agent.ownerId, schedule.chatClientId, agent.name, res.text).catch((e) =>
      console.error("[agentes] mensagem no chat falhou", e),
    );
  }
  return { ok: true, runId: run.id };
}

/** Posta no chat interno do cliente, só se o dono ainda tem acesso a ele. */
async function postToClientChat(ownerId: string, clientId: string, agentName: string, text: string) {
  const owner = await loadUserById(ownerId);
  if (!owner || !owner.isActive || !(await canAccessClient(owner, clientId))) return;
  const [client] = await db
    .select({ isActive: clients.isActive })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!client?.isActive) return;
  const suffix = "\n\n… (resposta completa no log do agente)";
  const body = text.length > MAX_CHAT_BODY ? text.slice(0, MAX_CHAT_BODY - suffix.length) + suffix : text;
  await db.insert(chatMessages).values({
    clientId,
    userId: null,
    authorName: `${agentName} (agente)`,
    body,
  });
}

/**
 * Chamado pelo agendador externo: roda os agendamentos vencidos. Cada um é
 * "reivindicado" antes de rodar (UPDATE condicionado ao next_run_at lido), então
 * duas chamadas simultâneas nunca executam o mesmo agendamento duas vezes. Não
 * há recuperação de execuções perdidas: o próximo disparo é calculado a partir de agora.
 */
export async function processDueSchedules(): Promise<{ skipped?: boolean; ran: number }> {
  if (!agentsEnabled()) return { skipped: true, ran: 0 };
  const now = new Date();
  const due = await db
    .select({ s: agentSchedules })
    .from(agentSchedules)
    .innerJoin(aiAgents, eq(aiAgents.id, agentSchedules.agentId))
    .where(and(eq(agentSchedules.enabled, true), lte(agentSchedules.nextRunAt, now)))
    .orderBy(asc(agentSchedules.nextRunAt))
    .limit(BATCH);

  const claimed: string[] = [];
  for (const { s } of due) {
    if (!s.nextRunAt) continue;
    const recurring = s.kind === "recorrente" && s.cron;
    const next = recurring ? nextCronRun(s.cron!, s.timezone, now) : null;
    const res = await db
      .update(agentSchedules)
      .set({
        nextRunAt: next,
        // Disparo único, ou cron que deixou de ser válido: desliga em vez de repetir.
        enabled: Boolean(recurring && next),
        updatedAt: now,
      })
      .where(and(eq(agentSchedules.id, s.id), eq(agentSchedules.nextRunAt, s.nextRunAt)))
      .returning({ id: agentSchedules.id });
    if (res.length) claimed.push(s.id);
  }

  await Promise.allSettled(claimed.map((id) => executeSchedule(id, { triggeredBy: null })));
  return { ran: claimed.length };
}
