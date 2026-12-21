import { resetAndMigrate, rawSql } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/db";
import { OXFORD_ORG_ID } from "@/db/schema";
import { runAsOrg } from "@/lib/tenant-context";
import { makeUser } from "../helpers/user";
import {
  addClientMessage,
  createTicket,
  getClientTicketWithMessages,
  listTicketsForClient,
  listTicketsForUser,
  processSlaReminders,
} from "@/lib/ticket-service";
import { createCustomMetric, deleteCustomMetric, listCustomMetrics } from "@/lib/custom-metrics";
import { buildPerformanceBlocks, syncIntegration } from "@/lib/metrics-service";
import {
  getPortalOnboarding,
  hasOnboarding,
  listTemplateSteps,
  startOnboarding,
} from "@/lib/onboarding-service";

// Chamados, métricas e onboarding com duas agências: cada uma só vê, grava e
// avisa dentro da própria organização. Métricas em ADS_MODE=sample: nenhuma
// chamada real às APIs de anúncio.
process.env.ADS_MODE = "sample";

const raw = rawSql();
const ORG_B = "00000000-0000-0000-0000-0000000000b2";
const ids = {
  adminOx: "40000000-0000-0000-0000-0000000000a1",
  adminB: "40000000-0000-0000-0000-0000000000b1",
  clientOx: "41000000-0000-0000-0000-0000000000a1",
  clientB: "41000000-0000-0000-0000-0000000000b1",
  contactOx: "42000000-0000-0000-0000-0000000000a1",
  contactB: "42000000-0000-0000-0000-0000000000b1",
  integB: "43000000-0000-0000-0000-0000000000b1",
};
const adminB = makeUser({ id: ids.adminB, isAdmin: true, organizationId: ORG_B });
const adminOx = makeUser({ id: ids.adminOx, isAdmin: true, organizationId: OXFORD_ORG_ID });

before(async () => {
  await resetAndMigrate();
  await raw`insert into organizations (id, name, slug) values (${ORG_B}, 'Agência B', 'agencia-b')`;
  await raw`insert into users (id, name, email, is_admin) values
    (${ids.adminOx}, 'Admin Ox', 'aox@example.test', true), (${ids.adminB}, 'Admin B', 'ab@example.test', true)`;
  await raw`insert into organization_members (organization_id, user_id, is_admin) values
    (${OXFORD_ORG_ID}, ${ids.adminOx}, true), (${ORG_B}, ${ids.adminB}, true)`;
  // Clientes sem PM: os avisos vão para os admins da organização.
  await raw`insert into clients (organization_id, id, name) values
    (${OXFORD_ORG_ID}, ${ids.clientOx}, 'Cliente Ox'), (${ORG_B}, ${ids.clientB}, 'Cliente B')`;
  await raw`insert into client_users (organization_id, id, client_id, name, email) values
    (${OXFORD_ORG_ID}, ${ids.contactOx}, ${ids.clientOx}, 'Contato Ox', 'cox@example.test'),
    (${ORG_B}, ${ids.contactB}, ${ids.clientB}, 'Contato B', 'cb@example.test')`;
});

after(async () => {
  await raw.end();
  await (db.$client as { end: () => Promise<void> }).end();
});

const ticketB = () =>
  createTicket({
    organizationId: ORG_B,
    clientId: ids.clientB,
    clientUserId: ids.contactB,
    clientUserName: "Contato B",
    subject: "Ajuda B",
    category: "outro",
    body: "Preciso de ajuda",
  });

test("chamado da agência B nasce na B e avisa só os admins da B", async () => {
  const res = await ticketB();
  assert.ok(res.ok);
  const [t] = await raw`select organization_id from support_tickets where id = ${res.id}`;
  const [m] = await raw`select organization_id from ticket_messages where ticket_id = ${res.id}`;
  assert.equal(t.organization_id, ORG_B);
  assert.equal(m.organization_id, ORG_B);
  const avisados = await raw`select user_id from notifications where kind = 'chamado_novo'`;
  assert.deepEqual(avisados.map((n) => n.user_id), [ids.adminB]);
});

test("chamado de outra organização ou cliente não aparece nem aceita mensagem", async () => {
  const [t] = await raw`select id from support_tickets where client_id = ${ids.clientB}`;
  assert.equal((await listTicketsForClient(ORG_B, ids.clientB)).length, 1);
  assert.equal((await listTicketsForClient(OXFORD_ORG_ID, ids.clientB)).length, 0);
  assert.equal(await getClientTicketWithMessages(ORG_B, ids.clientOx, t.id), null);
  assert.equal(await getClientTicketWithMessages(OXFORD_ORG_ID, ids.clientB, t.id), null);

  const invasao = await addClientMessage({
    organizationId: ORG_B,
    ticketId: t.id,
    clientId: ids.clientOx,
    clientUserId: ids.contactOx,
    clientUserName: "Contato Ox",
    body: "oi",
  });
  assert.equal(invasao.ok, false);

  assert.equal((await listTicketsForUser(adminB)).length, 1);
  assert.equal((await listTicketsForUser(adminOx)).length, 0);
});

test("criar chamado com cliente de outra organização falha sem gravar", async () => {
  const res = await createTicket({
    organizationId: ORG_B,
    clientId: ids.clientOx,
    clientUserId: ids.contactB,
    clientUserName: "Contato B",
    subject: "x",
    category: "outro",
    body: "x",
  });
  assert.equal(res.ok, false);
  const [{ n }] = await raw`select count(*)::int as n from support_tickets where client_id = ${ids.clientOx}`;
  assert.equal(n, 0);
});

test("aviso de prazo percorre cada organização e avisa os admins certos", async () => {
  await raw`insert into support_tickets (organization_id, client_id, opened_by_name, subject, due_at)
    values (${OXFORD_ORG_ID}, ${ids.clientOx}, 'Contato Ox', 'Ajuda Ox', now() - interval '1 day')`;
  await raw`update support_tickets set due_at = now() - interval '1 day' where client_id = ${ids.clientB}`;
  const sent = await processSlaReminders();
  assert.equal(sent, 2);
  const rows = await raw`select n.user_id, n.title from notifications n where kind = 'chamado_prazo_encerrado' order by n.title`;
  assert.deepEqual(
    rows.map((r) => ({ ...r })),
    [
      { user_id: ids.adminB, title: "Prazo encerrado: Ajuda B" },
      { user_id: ids.adminOx, title: "Prazo encerrado: Ajuda Ox" },
    ],
  );
  assert.equal(await processSlaReminders(), 0); // idempotente
});

test("métricas personalizadas são por organização", async () => {
  const id = await createCustomMetric(ORG_B, { name: "Custo B", formula: "{spend} / {clicks}", format: "currency" }, ids.adminB);
  assert.deepEqual((await listCustomMetrics(ORG_B)).map((m) => m.id), [id]);
  assert.equal((await listCustomMetrics(OXFORD_ORG_ID)).some((m) => m.id === id), false);
  await deleteCustomMetric(OXFORD_ORG_ID, id); // outra org: não apaga
  assert.equal((await listCustomMetrics(ORG_B)).length, 1);
});

test("sincronização grava snapshots na organização da integração e não cruza organização/cliente", async () => {
  await raw`insert into client_integrations (organization_id, id, client_id, platform, external_account_id, status)
    values (${ORG_B}, ${ids.integB}, ${ids.clientB}, 'meta_ads', 'act_b', 'ativa')`;
  assert.equal((await syncIntegration(OXFORD_ORG_ID, ids.integB)).ok, false);
  assert.equal((await syncIntegration(ORG_B, ids.integB, { clientId: ids.clientOx })).ok, false);

  const res = await syncIntegration(ORG_B, ids.integB, { clientId: ids.clientB });
  assert.ok(res.ok);
  const orgs = await raw`select distinct organization_id from metric_snapshots`;
  assert.deepEqual(orgs.map((o) => o.organization_id), [ORG_B]);

  assert.equal((await buildPerformanceBlocks(ORG_B, ids.clientB)).length, 1);
  assert.equal((await buildPerformanceBlocks(OXFORD_ORG_ID, ids.clientB)).length, 0);
});

test("onboarding usa o modelo da própria organização e o portal só vê o seu", async () => {
  await raw`insert into onboarding_template_steps (organization_id, title, responsible_role, client_visible)
    values (${ORG_B}, 'Etapa da B', 'pm', true)`;
  const modeloB = await runAsOrg(ORG_B, () => listTemplateSteps());
  assert.deepEqual(modeloB.map((s) => s.title), ["Etapa da B"]);

  const res = await runAsOrg(ORG_B, () => startOnboarding(ids.clientB, new Date(), ids.adminB));
  assert.ok(res.ok);
  const tasks = await raw`select distinct organization_id from tasks where client_id = ${ids.clientB}`;
  assert.deepEqual(tasks.map((t) => t.organization_id), [ORG_B]);
  const steps = await raw`select distinct organization_id from client_onboarding_steps`;
  assert.deepEqual(steps.map((t) => t.organization_id), [ORG_B]);

  assert.equal(await hasOnboarding(ORG_B, ids.clientB), true);
  assert.equal(await hasOnboarding(OXFORD_ORG_ID, ids.clientB), false);
  assert.deepEqual((await getPortalOnboarding(ORG_B, ids.clientB))?.steps.map((s) => s.title), ["Etapa da B"]);
  assert.equal(await getPortalOnboarding(OXFORD_ORG_ID, ids.clientB), null);

  // Cliente de outra organização: não inicia.
  const outra = await runAsOrg(ORG_B, () => startOnboarding(ids.clientOx, new Date(), ids.adminB));
  assert.equal(outra.ok, false);
});

test("conexão da Oxford não vale para integração de outra organização", async () => {
  const { resolveIntegrationCredential } = await import("@/lib/ads/credentials");
  process.env.META_ACCESS_TOKEN = "token-de-teste-oxford";
  try {
    assert.equal(
      await resolveIntegrationCredential({ organizationId: OXFORD_ORG_ID, platform: "meta_ads", credentialCipher: null }),
      "token-de-teste-oxford",
    );
    assert.equal(
      await resolveIntegrationCredential({ organizationId: ORG_B, platform: "meta_ads", credentialCipher: null }),
      null,
    );
  } finally {
    delete process.env.META_ACCESS_TOKEN;
  }
});

test("quem vê todos os clientes só acessa os da própria organização", async () => {
  const { canAccessClient } = await import("@/lib/scope");
  const coo = makeUser({ id: ids.adminB, organizationId: ORG_B, permissions: ["clientes.ver"] });
  assert.equal(await canAccessClient(coo, ids.clientB), true);
  assert.equal(await canAccessClient(coo, ids.clientOx), false);
});

test("lista de clientes só traz os da organização do contexto", async () => {
  const { listClients } = await import("@/lib/queries");
  const daB = await runAsOrg(ORG_B, () => listClients());
  assert.deepEqual(daB.map((c) => c.id), [ids.clientB]);
  const daOx = await runAsOrg(OXFORD_ORG_ID, () => listClients());
  assert.deepEqual(daOx.map((c) => c.id), [ids.clientOx]);
});
