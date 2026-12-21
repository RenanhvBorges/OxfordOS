import { resetAndMigrate, rawSql } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/db";
import { OXFORD_ORG_ID } from "@/db/schema";
import { sql } from "drizzle-orm";
import { withTenant } from "@/lib/db/tenant";
import { runAsOrg } from "@/lib/tenant-context";
import { makeUser } from "../helpers/user";
import { createAgent, getAgent, getAgentStats, listAgents } from "@/lib/agents/agent-service";
import { getDocument, listDocuments, writeDocument } from "@/lib/agents/document-service";
import { deleteSchedule, listSchedules } from "@/lib/agents/schedule-service";
import { executeSchedule, processDueSchedules, runScheduleNow } from "@/lib/agents/schedule-runner";
import { processDueAgentTasks, runAgentTask } from "@/lib/agents/task-runner";
import { pickIntegration, undoAgentAction } from "@/lib/agents/actions/executor";

// Agentes (2b6) com duas agências. Nenhuma chamada a provedor de IA nem a
// plataforma de anúncios: os cenários param antes (agente pausado, sem chave,
// registro de outra organização).
process.env.BETTER_AUTH_SECRET ??= "teste-local-0123456789abcdef0123456789";
process.env.ENCRYPTION_KEY ??= "ci-chave-de-teste";
process.env.AGENTS_ENABLED = "true";

const raw = rawSql();
const ORG_B = "00000000-0000-0000-0000-0000000000b6";
const ids = {
  ownerOx: "60000000-0000-0000-0000-0000000000a1",
  ownerB: "60000000-0000-0000-0000-0000000000b1",
  clientOx: "61000000-0000-0000-0000-0000000000a1",
  clientB: "61000000-0000-0000-0000-0000000000b1",
  agentOx: "62000000-0000-0000-0000-0000000000a1",
  agentB: "62000000-0000-0000-0000-0000000000b1",
  // Dado errado de propósito: dono da B, mas linha na Oxford.
  agentStray: "62000000-0000-0000-0000-0000000000c1",
  schedOx: "63000000-0000-0000-0000-0000000000a1",
  schedB: "63000000-0000-0000-0000-0000000000b1",
  schedStray: "63000000-0000-0000-0000-0000000000c1",
  agentStrayB: "62000000-0000-0000-0000-0000000000c2",
  taskOx: "64000000-0000-0000-0000-0000000000a1",
  taskB: "64000000-0000-0000-0000-0000000000b1",
  logOx: "65000000-0000-0000-0000-0000000000a1",
  integOx: "66000000-0000-0000-0000-0000000000a1",
  logOwnOx: "65000000-0000-0000-0000-0000000000a2",
};
const ownerB = makeUser({ id: ids.ownerB, name: "Dono B", isAdmin: true, organizationId: ORG_B });
const inB = <T>(fn: () => Promise<T>) => runAsOrg(ORG_B, fn);
const actorB = { userId: ids.ownerB, agentId: null, name: "Dono B" };

before(async () => {
  await resetAndMigrate();
  await raw`insert into organizations (id, name, slug) values (${ORG_B}, 'Agência B', 'agencia-b6')`;
  await raw`insert into users (id, name, email, is_admin) values
    (${ids.ownerOx}, 'Dono Ox', 'dox6@example.test', true),
    (${ids.ownerB}, 'Dono B', 'db6@example.test', true)`;
  await raw`insert into organization_members (organization_id, user_id, is_admin) values
    (${OXFORD_ORG_ID}, ${ids.ownerOx}, true), (${ORG_B}, ${ids.ownerB}, true)`;
  await raw`insert into clients (organization_id, id, name) values
    (${OXFORD_ORG_ID}, ${ids.clientOx}, 'Cliente Ox'), (${ORG_B}, ${ids.clientB}, 'Cliente B')`;
  // Agentes pausados e sem chave: nenhuma execução chega a chamar a IA.
  await raw`insert into ai_agents (organization_id, id, owner_id, name, instructions, model, is_active) values
    (${OXFORD_ORG_ID}, ${ids.agentOx}, ${ids.ownerOx}, 'Agente Ox', 'x', 'm', false),
    (${ORG_B}, ${ids.agentB}, ${ids.ownerB}, 'Agente B', 'x', 'm', false),
    (${OXFORD_ORG_ID}, ${ids.agentStray}, ${ids.ownerB}, 'Agente perdido', 'x', 'm', false)`;
  await raw`insert into agent_clients (organization_id, agent_id, client_id) values
    (${OXFORD_ORG_ID}, ${ids.agentOx}, ${ids.clientOx}), (${ORG_B}, ${ids.agentB}, ${ids.clientB})`;
  const past = new Date(Date.now() - 60_000);
  await raw`insert into agent_schedules (organization_id, id, agent_id, name, prompt, kind, run_at, next_run_at, enabled) values
    (${OXFORD_ORG_ID}, ${ids.schedOx}, ${ids.agentOx}, 'Rotina Ox', 'p', 'uma_vez', ${past}, ${past}, true),
    (${ORG_B}, ${ids.schedB}, ${ids.agentB}, 'Rotina B', 'p', 'uma_vez', ${past}, ${past}, true)`;
  await raw`insert into client_integrations (organization_id, id, client_id, platform, external_account_id) values
    (${OXFORD_ORG_ID}, ${ids.integOx}, ${ids.clientOx}, 'meta_ads', 'act_1')`;
  await raw`insert into agent_action_log (organization_id, id, agent_id, agent_name, origin, owner_user_id, client_id,
      client_name, platform, account_id, object_type, object_id, action, status)
    values (${OXFORD_ORG_ID}, ${ids.logOx}, ${ids.agentOx}, 'Agente Ox', 'chat', ${ids.ownerB}, ${ids.clientOx},
      'Cliente Ox', 'meta_ads', 'act_1', 'campanha', 'c1', 'pausar', 'executada')`;
});

after(async () => {
  await raw.end();
  await (db.$client as { end: () => Promise<void> }).end();
});

test("agentes: dono só lista e abre agentes da própria organização", async () => {
  const list = await inB(() => listAgents(ids.ownerB));
  assert.deepEqual(list.map((a) => a.id), [ids.agentB], "linha da Oxford com dono da B não aparece");
  assert.equal(await inB(() => getAgent(ids.ownerB, ids.agentStray)), null);
  assert.equal(await inB(() => getAgent(ids.ownerB, ids.agentOx)), null);
  const stats = await inB(() => getAgentStats(ids.ownerB));
  assert.deepEqual([...stats.keys()], [ids.agentB]);
});

test("agentes: criar não vincula cliente de outra organização e grava na org", async () => {
  const input = {
    name: "Novo", instructions: "faça", personality: "", providerId: "", model: "m",
    maxRunsPerDay: "", maxTeamRunsPerDay: "", isActive: false, teamChat: false, avatarSeed: "", color: "",
    tools: [], allowedActions: [], simulate: true, maxActionsPerRun: "", maxActionsPerDay: "", maxBudgetChangePct: "",
  };
  const cross = await inB(() => createAgent(ownerB, { ...input, clientIds: [ids.clientOx] }));
  assert.equal(cross.ok, false);
  const ok = await inB(() => createAgent(ownerB, { ...input, clientIds: [ids.clientB] }));
  assert.ok(ok.ok);
  const [a] = await raw`select organization_id from ai_agents where id = ${ok.id}`;
  assert.equal(a.organization_id, ORG_B);
  const [l] = await raw`select organization_id from agent_clients where agent_id = ${ok.id}`;
  assert.equal(l.organization_id, ORG_B);
});

test("documentos: gravados na organização; cliente de outra some", async () => {
  const cross = await inB(() => writeDocument({ clientId: ids.clientOx, path: "notas.md", content: "x", actor: actorB }));
  assert.equal(cross.ok, false);
  const [none] = await raw`select count(*)::int as n from client_documents where client_id = ${ids.clientOx}`;
  assert.equal(none.n, 0);

  await runAsOrg(OXFORD_ORG_ID, () =>
    writeDocument({ clientId: ids.clientOx, path: "notas.md", content: "da Oxford", actor: actorB }),
  );
  assert.equal(await inB(() => getDocument(ids.clientOx, "notas.md")), null);
  assert.deepEqual(await inB(() => listDocuments(ids.clientOx)), []);

  const mine = await inB(() => writeDocument({ clientId: ids.clientB, path: "notas.md", content: "da B", actor: actorB }));
  assert.ok(mine.ok);
  const rows = await raw`select d.organization_id as d, v.organization_id as v from client_documents d
    join client_document_versions v on v.document_id = d.id where d.client_id = ${ids.clientB}`;
  assert.deepEqual(rows.map((r) => [r.d, r.v]), [[ORG_B, ORG_B]]);
});

test("agendamentos: tela do dono não enxerga nem apaga os de outra organização", async () => {
  assert.deepEqual(await inB(() => listSchedules(ids.ownerB, ids.agentOx)), []);
  const del = await inB(() => deleteSchedule(ids.ownerB, ids.schedOx));
  assert.equal(del.ok, false);
  const run = await runScheduleNow(ownerB, ids.schedOx);
  assert.equal(run.ok, false);
  const cross = await executeSchedule(ORG_B, ids.schedOx, { triggeredBy: null });
  assert.equal(cross.ok, false);
  const [still] = await raw`select last_run_at from agent_schedules where id = ${ids.schedOx}`;
  assert.equal(still.last_run_at, null, "execução cruzada não toca o agendamento");
});

test("cron de agendamentos: percorre as organizações e grava cada execução na sua", async () => {
  const res = await processDueSchedules();
  assert.equal(res.ran, 2);
  const runs = await raw`select organization_id, schedule_id, status from agent_runs where origin = 'agendada' order by organization_id`;
  assert.deepEqual(
    runs.map((r) => [r.organization_id, r.schedule_id, r.status]).sort(),
    [[OXFORD_ORG_ID, ids.schedOx, "erro"], [ORG_B, ids.schedB, "erro"]].sort(),
  );
  const notes = await raw`select organization_id, user_id from notifications where kind = 'agente'`;
  assert.ok(notes.every((n) => (n.user_id === ids.ownerB) === (n.organization_id === ORG_B)));
});

test("agendamento: dono que não é da organização do agente desliga a rotina", async () => {
  // Dado errado: agente da B com dono da Oxford. Não pode rodar com a chave dele.
  await raw`insert into ai_agents (organization_id, id, owner_id, name, instructions, model, is_active) values
    (${ORG_B}, ${ids.agentStrayB}, ${ids.ownerOx}, 'Agente cruzado', 'x', 'm', true)`;
  await raw`insert into agent_schedules (organization_id, id, agent_id, name, prompt, kind, cron, timezone, enabled) values
    (${ORG_B}, ${ids.schedStray}, ${ids.agentStrayB}, 'Rotina cruzada', 'p', 'recorrente', '0 9 * * *', 'America/Sao_Paulo', true)`;
  const res = await executeSchedule(ORG_B, ids.schedStray, { triggeredBy: null });
  assert.equal(res.ok, false);
  const [s] = await raw`select enabled, last_run_at from agent_schedules where id = ${ids.schedStray}`;
  assert.equal(s.enabled, false);
  assert.equal(s.last_run_at, null);
});

test("tarefas de agente: execução manual cruzada recusada; cron grava na org da tarefa", async () => {
  await raw`update ai_agents set is_active = true where id in (${ids.agentOx}, ${ids.agentB})`;
  await raw`insert into tasks (organization_id, id, title, area, created_by, client_id, status, assignee_agent_id) values
    (${OXFORD_ORG_ID}, ${ids.taskOx}, 'Tarefa Ox', 'trafego', ${ids.ownerOx}, ${ids.clientOx}, 'a_fazer', ${ids.agentOx}),
    (${ORG_B}, ${ids.taskB}, 'Tarefa B', 'trafego', ${ids.ownerB}, ${ids.clientB}, 'a_fazer', ${ids.agentB})`;

  const cross = await runAgentTask(ORG_B, ids.taskOx, { manualBy: ids.ownerB });
  assert.equal(cross.ok, false);
  const [untouched] = await raw`select agent_started_at from tasks where id = ${ids.taskOx}`;
  assert.equal(untouched.agent_started_at, null);

  // Sem chave de IA: as duas falham antes de chamar o provedor.
  await processDueAgentTasks();
  const runs = await raw`select organization_id, agent_id from agent_runs where origin = 'tarefa'`;
  assert.deepEqual(
    runs.map((r) => [r.organization_id, r.agent_id]).sort(),
    [[OXFORD_ORG_ID, ids.agentOx], [ORG_B, ids.agentB]].sort(),
  );
  const acts = await raw`select t.organization_id as t, a.organization_id as a from task_activity a
    join tasks t on t.id = a.task_id where a.action = 'agente_falhou'`;
  assert.ok(acts.length >= 2 && acts.every((r) => r.t === r.a));
});

test("ações de anúncio: integração e desfazer ficam na organização", async () => {
  const picked = await pickIntegration(ORG_B, ids.clientOx, "meta_ads");
  assert.equal(picked.ok, false, "integração da Oxford não é achada pela B");
  const own = await pickIntegration(OXFORD_ORG_ID, ids.clientOx, "meta_ads");
  assert.ok(own.ok);
  // Registro da Oxford com dono = usuário da B (dado errado): a B não desfaz.
  const undo = await undoAgentAction(ids.ownerB, ORG_B, ids.logOx);
  assert.equal(undo.ok, false);
  const [log] = await raw`select count(*)::int as n from agent_action_log where undo_of_id = ${ids.logOx}`;
  assert.equal(log.n, 0);
});

test("desfazer na própria organização: credencial lida fora da transação (sem aninhar)", async () => {
  // Modo estrito: withTenant aninhado lançaria erro. Sem credencial cadastrada, o desfazer
  // tem de parar em "não conectada" (lida antes da transação), sem chamar a plataforma.
  await raw`insert into agent_action_log (organization_id, id, agent_id, agent_name, origin, owner_user_id, client_id,
      client_name, platform, account_id, object_type, object_id, action, status, before, after)
    values (${OXFORD_ORG_ID}, ${ids.logOwnOx}, ${ids.agentOx}, 'Agente Ox', 'chat', ${ids.ownerOx}, ${ids.clientOx},
      'Cliente Ox', 'meta_ads', 'act_1', 'campanha', 'c2', 'pausar', 'executada',
      ${raw.json({ status: "ACTIVE" })}, ${raw.json({ status: "PAUSED" })})`;
  const prev = { actions: process.env.AGENTS_ACTIONS_ENABLED, mode: process.env.ADS_MODE };
  process.env.AGENTS_ACTIONS_ENABLED = "true";
  delete process.env.ADS_MODE;
  try {
    const res = await undoAgentAction(ids.ownerOx, OXFORD_ORG_ID, ids.logOwnOx);
    assert.equal(res.ok, false);
    assert.match(res.error ?? "", /não conectada/);
  } finally {
    process.env.AGENTS_ACTIONS_ENABLED = prev.actions;
    if (prev.mode === undefined) delete process.env.ADS_MODE;
    else process.env.ADS_MODE = prev.mode;
  }
});

test("withTenant independente: grava mesmo se a transação de fora desfizer", async () => {
  // Log de intenção, como o do executor (sql cru para não depender do formato dele).
  const intent = sql`insert into agent_action_log (organization_id, agent_id, agent_name, origin, owner_user_id,
    client_id, client_name, platform, account_id, object_type, object_id, action, status)
    values (${ORG_B}, ${ids.agentB}, 'Agente B', 'chat', ${ids.ownerB}, ${ids.clientB}, 'Cliente B', 'meta_ads',
    'act_b', 'campanha', 'intencao', 'pausar', 'pendente')`;
  await assert.rejects(
    withTenant(ORG_B, async () => {
      await withTenant(ORG_B, (tx) => tx.execute(intent), { independent: true });
      throw new Error("falha de propósito");
    }),
    /falha de propósito/,
  );
  const [row] = await raw`select organization_id from agent_action_log where object_id = 'intencao'`;
  assert.equal(row.organization_id, ORG_B);
  // Aninhar sem a opção continua barrado (modo estrito nos testes).
  await assert.rejects(withTenant(ORG_B, () => withTenant(ORG_B, async () => 1)));
});
