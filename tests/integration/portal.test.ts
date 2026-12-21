import { resetAndMigrate, rawSql } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { db } from "@/db";
import { OXFORD_ORG_ID } from "@/db/schema";
import { findClientBySessionToken, openClientSessionFromLink } from "@/lib/client-auth";
import {
  createDeliverable,
  decideDeliverable,
  getClientDeliverable,
  listDecisionLogForClient,
  listDeliverablesForClient,
  sendDeliverableForApproval,
} from "@/lib/deliverable-service";

// Portal do cliente com duas agências: o cliente da agência B só enxerga e
// decide o que é dele, e tudo que o portal grava nasce na organização B (o
// DEFAULT da coluna ainda é a Oxford — gravar sem org explícita seria bug).

const raw = rawSql();
const ORG_B = "00000000-0000-0000-0000-0000000000b2";
const ids = {
  userB: "20000000-0000-0000-0000-0000000000b1",
  clientOx: "21000000-0000-0000-0000-0000000000a1",
  clientB: "21000000-0000-0000-0000-0000000000b1",
  contactOx: "22000000-0000-0000-0000-0000000000a1",
  contactB: "22000000-0000-0000-0000-0000000000b1",
  taskB: "23000000-0000-0000-0000-0000000000b1",
};
const TOKEN_B = "token-permanente-do-contato-b";
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

before(async () => {
  await resetAndMigrate();
  await raw`insert into organizations (id, name, slug) values (${ORG_B}, 'Agência B', 'agencia-b')`;
  await raw`insert into users (id, name, email) values (${ids.userB}, 'Operador B', 'opb@example.test')`;
  await raw`insert into organization_members (organization_id, user_id) values (${ORG_B}, ${ids.userB})`;
  await raw`insert into clients (organization_id, id, name) values
    (${OXFORD_ORG_ID}, ${ids.clientOx}, 'Cliente Oxford'), (${ORG_B}, ${ids.clientB}, 'Cliente B')`;
  await raw`insert into client_users (organization_id, id, client_id, name, email, access_token_hash) values
    (${OXFORD_ORG_ID}, ${ids.contactOx}, ${ids.clientOx}, 'Contato Ox', 'cox@example.test', null),
    (${ORG_B}, ${ids.contactB}, ${ids.clientB}, 'Contato B', 'cb@example.test', ${sha(TOKEN_B)})`;
  await raw`insert into tasks (organization_id, id, title, area, status, client_id, created_by)
    values (${ORG_B}, ${ids.taskB}, 'Peça B', 'trafego', 'em_execucao', ${ids.clientB}, ${ids.userB})`;
  await raw`insert into deliverables (organization_id, client_id, title, status) values
    (${OXFORD_ORG_ID}, ${ids.clientOx}, 'Entrega Oxford', 'pendente')`;
});

after(async () => {
  await raw.end();
  await (db.$client as { end: () => Promise<void> }).end();
});

test("link de acesso abre sessão na organização do contato", async () => {
  const res = await openClientSessionFromLink(TOKEN_B);
  assert.ok(res.ok);
  const [s] = await raw`select organization_id from client_sessions where token = ${res.sessionToken}`;
  assert.equal(s.organization_id, ORG_B);

  const client = await findClientBySessionToken(res.sessionToken);
  assert.equal(client?.organizationId, ORG_B);
  assert.equal(client?.clientId, ids.clientB);
});

test("link temporário antigo é de uso único", async () => {
  await raw`insert into client_magic_links (organization_id, client_user_id, token, expires_at)
    values (${ORG_B}, ${ids.contactB}, 'temp-b', now() + interval '30 minutes')`;
  const first = await openClientSessionFromLink("temp-b");
  assert.ok(first.ok);
  const second = await openClientSessionFromLink("temp-b");
  assert.equal(second.ok, false);
});

test("entregável criado e enviado pela agência B nasce na organização B", async () => {
  const d = await createDeliverable({
    organizationId: ORG_B,
    clientId: ids.clientB,
    taskId: ids.taskB,
    title: "Criativo B",
    description: null,
    createdBy: ids.userB,
    links: [{ url: "https://example.test/b", title: null }],
  });
  const [link] = await raw`select organization_id from deliverable_links where deliverable_id = ${d.id}`;
  assert.equal(d.organizationId, ORG_B);
  assert.equal(link.organization_id, ORG_B);

  // Colaborador de outra organização não envia o entregável da B.
  const outra = await sendDeliverableForApproval(d.id, { id: ids.userB, organizationId: OXFORD_ORG_ID });
  assert.equal(outra.ok, false);

  const ok = await sendDeliverableForApproval(d.id, { id: ids.userB, organizationId: ORG_B });
  assert.ok(ok.ok);
  const [act] = await raw`select organization_id from task_activity where task_id = ${ids.taskB} and action = 'enviou_aprovacao'`;
  assert.equal(act.organization_id, ORG_B);
});

test("cliente da B só vê os próprios entregáveis", async () => {
  const daB = await listDeliverablesForClient(ORG_B, ids.clientB, ["pendente"]);
  assert.deepEqual(daB.map((d) => d.title), ["Criativo B"]);
  assert.equal(daB[0].links.length, 1);

  // Cliente da Oxford pedido com a organização errada: nada.
  assert.deepEqual(await listDeliverablesForClient(ORG_B, ids.clientOx), []);

  const [ox] = await raw`select id from deliverables where client_id = ${ids.clientOx}`;
  assert.equal(await getClientDeliverable(ORG_B, ids.clientB, ox.id), null);
});

test("decisão só vale para entregável do próprio cliente e grava na organização dele", async () => {
  const [ox] = await raw`select id from deliverables where client_id = ${ids.clientOx}`;
  const invasao = await decideDeliverable({
    organizationId: ORG_B,
    clientId: ids.clientB,
    deliverableId: ox.id,
    clientUserId: ids.contactB,
    clientUserName: "Contato B",
    decision: "aprovado",
    comment: null,
  });
  assert.equal(invasao.ok, false);
  const [aindaPendente] = await raw`select status from deliverables where id = ${ox.id}`;
  assert.equal(aindaPendente.status, "pendente");

  const [b] = await raw`select id from deliverables where client_id = ${ids.clientB}`;
  const ok = await decideDeliverable({
    organizationId: ORG_B,
    clientId: ids.clientB,
    deliverableId: b.id,
    clientUserId: ids.contactB,
    clientUserName: "Contato B",
    decision: "aprovado",
    comment: null,
  });
  assert.ok(ok.ok);
  const logs = await raw`select organization_id from approval_log`;
  assert.deepEqual(logs.map((l) => l.organization_id), [ORG_B]);
  const [act] = await raw`select organization_id from task_activity where action = 'cliente_aprovou'`;
  assert.equal(act.organization_id, ORG_B);

  assert.equal((await listDecisionLogForClient(ORG_B, ids.clientB)).length, 1);
  assert.equal((await listDecisionLogForClient(OXFORD_ORG_ID, ids.clientB)).length, 0);
});

test("contato desativado não abre sessão por link temporário (e não gasta o link)", async () => {
  await raw`update client_users set is_active = false where id = ${ids.contactB}`;
  await raw`insert into client_magic_links (organization_id, client_user_id, token, expires_at)
    values (${ORG_B}, ${ids.contactB}, 'temp-inativo', now() + interval '30 minutes')`;
  const res = await openClientSessionFromLink("temp-inativo");
  assert.equal(res.ok, false);
  const [l] = await raw`select used_at from client_magic_links where token = 'temp-inativo'`;
  assert.equal(l.used_at, null);
  await raw`update client_users set is_active = true where id = ${ids.contactB}`;
});

test("sessão gravada em organização diferente da do cliente não vale (falha fechada)", async () => {
  await raw`insert into client_sessions (organization_id, client_user_id, token, expires_at)
    values (${OXFORD_ORG_ID}, ${ids.contactB}, 'sessao-org-errada', now() + interval '1 day')`;
  assert.equal(await findClientBySessionToken("sessao-org-errada"), null);
});
