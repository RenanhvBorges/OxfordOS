import "server-only";
import { withTenant } from "@/lib/db/tenant";
import { runAsOrg } from "@/lib/tenant-context";
import { listOperatingOrgIds } from "@/lib/org-members";
import {
  agentRuns,
  agentSchedules,
  aiAgents,
  clients,
} from "@/db/schema";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import { notifyUsers } from "@/lib/notification-service";
import { canAccessClient } from "@/lib/scope";
import { can, loadUserById, type CurrentUser } from "@/lib/session";
import { agentsEnabled } from "./flags";
import { nextCronRun } from "./cron";
import { stripMarkdown } from "./schedule-format";
import { resolveProviderKey } from "./provider-service";
import { buildSystem, executeRun, startRun } from "./run-service";
import { buildToolset } from "./tools/registry";
import { insertAgentChatMessage } from "./team-chat-service";
import { log } from "@/lib/log";

/**
 * Executor dos agendamentos. Fica isolado do resto do sistema: uma falha aqui
 * (provedor fora do ar, chave inválida...) vira registro no log do agente e
 * nunca derruba o endpoint nem outras execuções (PRD §12.4).
 *
 * Multi-tenant: cada agendamento roda na organização do agente — consultas com
 * withTenant(orgId) e filtro explícito, e a execução inteira dentro de
 * runAsOrg(orgId), para as ferramentas (que usam tenantDb) acharem a organização
 * sem usuário logado.
 */

/** Quantos agendamentos vencidos uma chamada do cron processa (cabe no tempo da função). */
const BATCH = 3;
/** Intervalo mínimo entre duas execuções manuais do mesmo agendamento. */
const MANUAL_COOLDOWN_MS = 60_000;

type Outcome = { ok: true; runId: string } | { ok: false; error: string };

export function executeSchedule(
  orgId: string,
  scheduleId: string,
  opts: { triggeredBy: string | null },
): Promise<Outcome> {
  return runAsOrg(orgId, () => executeScheduleInOrg(orgId, scheduleId, opts));
}

async function executeScheduleInOrg(
  orgId: string,
  scheduleId: string,
  opts: { triggeredBy: string | null },
): Promise<Outcome> {
  const ofSchedule = and(eq(agentSchedules.organizationId, orgId), eq(agentSchedules.id, scheduleId));
  const [row] = await withTenant(orgId, (tx) =>
    tx
      .select({ s: agentSchedules, agent: aiAgents })
      .from(agentSchedules)
      .innerJoin(aiAgents, eq(aiAgents.id, agentSchedules.agentId))
      .where(and(ofSchedule, eq(aiAgents.organizationId, orgId)))
      .limit(1),
  );
  if (!row) return { ok: false, error: "Agendamento não encontrado." };
  const { s: schedule, agent } = row;

  // O dono precisa continuar ativo, com permissão e na organização do agente: se foi
  // desativado, perdeu o cargo ou mudou de organização, o agendamento é desligado em vez
  // de seguir gastando a chave de IA dele.
  const owner = await loadUserById(agent.ownerId, orgId);
  if (!owner || !owner.isActive || owner.organizationId !== orgId || !can(owner, "agentes.gerenciar")) {
    await withTenant(orgId, (tx) =>
      tx
        .update(agentSchedules)
        .set({ enabled: false, nextRunAt: null, updatedAt: new Date() })
        .where(ofSchedule),
    );
    return { ok: false, error: "O dono do agente está inativo ou sem permissão para usar agentes." };
  }
  const title = `${agent.name}: ${schedule.name}`;
  const href = `/agentes/${agent.id}?aba=log`;

  const notifyFailure = async (error: string) => {
    if (schedule.notifyOwner) {
      await notifyUsers(agent.organizationId, [agent.ownerId], { kind: "agente", title: `${title} — falhou`, body: error, href }).catch(
        (e) => log.error("[agentes] notificação falhou", { err: e }),
      );
    }
  };

  await withTenant(orgId, (tx) => tx.update(agentSchedules).set({ lastRunAt: new Date() }).where(ofSchedule));

  const logFailure = async (error: string): Promise<Outcome> => {
    await withTenant(orgId, (tx) =>
      tx.insert(agentRuns).values({
        organizationId: orgId,
        agentId: agent.id,
        triggeredBy: opts.triggeredBy,
        scheduleId,
        origin: "agendada",
        status: "erro",
        model: agent.model,
        input: schedule.prompt,
        error,
        finishedAt: new Date(),
      }),
    );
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
  if ("limit" in run) {
    // Limite diário: não vira execução (não consumiria o limite de novo), só aviso.
    await notifyFailure(run.limit);
    return { ok: false, error: run.limit };
  }

  const res = await executeRun({
    runId: run.id,
    agent,
    key,
    system: buildSystem(
      agent,
      `Esta é a execução agendada "${schedule.name}", sem ninguém acompanhando em tempo real. ` +
        "Use apenas as ferramentas listadas (dados de campanhas e ações só existem se constarem entre elas). " +
        "Entregue o resultado final completo.",
    ),
    messages: [{ role: "user", content: schedule.prompt }],
    tooling: await buildToolset({
      agent,
      runId: run.id,
      callerIsOwner: true,
      activeClientId: null,
      allowActions: schedule.allowActions,
      triggeredBy: { userId: null, name: `Agendamento "${schedule.name}"`, origin: "agendada" },
    }).catch((e) => {
      log.error("[agentes] ferramentas indisponíveis", { err: e });
      return null;
    }),
  });
  if (!res.ok) {
    await notifyFailure(res.error);
    return { ok: false, error: res.error };
  }

  // Entregas opcionais; cada uma é isolada, uma falha não afeta as outras.
  if (schedule.notifyOwner) {
    await notifyUsers(agent.organizationId, [agent.ownerId], {
      kind: "agente",
      title,
      body: stripMarkdown(res.text).slice(0, 200),
      href,
    }).catch((e) => log.error("[agentes] notificação falhou", { err: e }));
  }
  if (schedule.chatClientId) {
    await postToClientChat(owner, schedule.chatClientId, agent, res.text).catch((e) =>
      log.error("[agentes] mensagem no chat falhou", { err: e }),
    );
  }
  return { ok: true, runId: run.id };
}

/** Posta no chat interno do cliente, só se o dono ainda tem acesso a ele. */
async function postToClientChat(
  owner: CurrentUser,
  clientId: string,
  agent: { id: string; name: string; organizationId: string },
  text: string,
) {
  if (!(await canAccessClient(owner, clientId))) return;
  const [client] = await withTenant(agent.organizationId, (tx) =>
    tx
      .select({ isActive: clients.isActive })
      .from(clients)
      .where(and(eq(clients.organizationId, agent.organizationId), eq(clients.id, clientId)))
      .limit(1),
  );
  if (!client?.isActive) return;
  await insertAgentChatMessage(clientId, agent, text);
}

/**
 * Chamado pelo agendador externo: roda os agendamentos vencidos. Cada um é
 * "reivindicado" antes de rodar (UPDATE condicionado ao next_run_at lido), então
 * duas chamadas simultâneas nunca executam o mesmo agendamento duas vezes. Não
 * há recuperação de execuções perdidas: o próximo disparo é calculado a partir de agora.
 *
 * Percorre as organizações em operação (mais antigas primeiro) até somar BATCH
 * agendamentos; a falha de uma organização não impede as outras. Justiça entre
 * organizações (uma com muitos vencidos ocupa o lote) fica para quando houver
 * a segunda agência (docs/escala/fase-2-multi-tenancy.md).
 */
export async function processDueSchedules(): Promise<{ skipped?: boolean; ran: number }> {
  if (!agentsEnabled()) return { skipped: true, ran: 0 };
  const now = new Date();
  const claimed: { orgId: string; id: string }[] = [];
  for (const orgId of await listOperatingOrgIds()) {
    if (claimed.length >= BATCH) break;
    try {
      const ids = await claimDueInOrg(orgId, now, BATCH - claimed.length);
      claimed.push(...ids.map((id) => ({ orgId, id })));
    } catch (err) {
      log.error("[agentes] agendamentos falharam numa organização", { orgId, err });
    }
  }

  await Promise.allSettled(claimed.map((c) => executeSchedule(c.orgId, c.id, { triggeredBy: null })));
  return { ran: claimed.length };
}

async function claimDueInOrg(orgId: string, now: Date, limit: number): Promise<string[]> {
  const due = await withTenant(orgId, (tx) =>
    tx
      .select({ s: agentSchedules })
      .from(agentSchedules)
      .innerJoin(aiAgents, eq(aiAgents.id, agentSchedules.agentId))
      .where(
        and(
          eq(agentSchedules.organizationId, orgId),
          eq(aiAgents.organizationId, orgId),
          eq(agentSchedules.enabled, true),
          lte(agentSchedules.nextRunAt, now),
        ),
      )
      .orderBy(asc(agentSchedules.nextRunAt))
      .limit(limit),
  );

  const claimed: string[] = [];
  for (const { s } of due) {
    if (!s.nextRunAt) continue;
    const lastSeen = s.nextRunAt;
    const recurring = s.kind === "recorrente" && s.cron;
    const next = recurring ? nextCronRun(s.cron!, s.timezone, now) : null;
    const res = await withTenant(orgId, (tx) =>
      tx
        .update(agentSchedules)
        .set({
          nextRunAt: next,
          // Disparo único, ou cron que deixou de ser válido: desliga em vez de repetir.
          enabled: Boolean(recurring && next),
          updatedAt: now,
        })
        // Compara em milissegundos: o JS só tem essa precisão e o Postgres guarda microssegundos
        // (ex: um horário ajustado à mão com now()). Igualdade exata deixaria o agendamento preso.
        .where(
          and(
            eq(agentSchedules.organizationId, orgId),
            eq(agentSchedules.id, s.id),
            sql`date_trunc('milliseconds', ${agentSchedules.nextRunAt}) = ${lastSeen.toISOString()}::timestamp`,
          ),
        )
        .returning({ id: agentSchedules.id }),
    );
    if (res.length) claimed.push(s.id);
  }
  return claimed;
}

/** "Executar agora": roda o agendamento na hora, só se o agente é do usuário. Não altera a próxima execução. */
export async function runScheduleNow(owner: { id: string; organizationId: string }, scheduleId: string): Promise<Outcome> {
  const orgId = owner.organizationId;
  const [row] = await withTenant(orgId, (tx) =>
    tx
      .select({ id: agentSchedules.id, lastRunAt: agentSchedules.lastRunAt })
      .from(agentSchedules)
      .innerJoin(aiAgents, eq(aiAgents.id, agentSchedules.agentId))
      .where(
        and(
          eq(agentSchedules.organizationId, orgId),
          eq(aiAgents.organizationId, orgId),
          eq(agentSchedules.id, scheduleId),
          eq(aiAgents.ownerId, owner.id),
        ),
      )
      .limit(1),
  );
  if (!row) return { ok: false, error: "Agendamento não encontrado." };
  // Evita cliques repetidos/paralelos gastando a chave de IA.
  if (row.lastRunAt && Date.now() - row.lastRunAt.getTime() < MANUAL_COOLDOWN_MS) {
    return { ok: false, error: "Este agendamento acabou de executar. Aguarde um minuto." };
  }
  return executeSchedule(orgId, scheduleId, { triggeredBy: owner.id });
}
