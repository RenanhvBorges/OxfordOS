import { resetAndMigrate, rawSql } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/db";
import { OXFORD_ORG_ID } from "@/db/schema";
import { runAsOrg } from "@/lib/tenant-context";
import { makeUser } from "../helpers/user";
import { loadUserById } from "@/lib/session";
import { listNotifications, markAllRead, notifyUsers, unreadCount } from "@/lib/notification-service";
import { deleteMessage, listChatsForUser, listMessages, sendMessage } from "@/lib/chat-service";
import { deleteMember, isMemberOf, memberStatus, setMemberActive } from "@/lib/users";
import { acceptInvitation, createInvitation } from "@/lib/invitations";
import { createAudit, createSos, getSos, listOpenSosForAreas } from "@/lib/head-service";
import { portfolioHealth } from "@/lib/health-service";
import { buildSalesBlock } from "@/lib/sales-service";
import { getPlatformCredential, savePlatformCredential } from "@/lib/ads/credentials";

// Restante do legado (2b5) com duas agências: sessão/cargos, notificações,
// chat, admin de usuários, convites, Head, saúde da carteira, vendas e
// credenciais da Oxford. Nenhuma chamada a API externa.
process.env.BETTER_AUTH_SECRET ??= "teste-local-0123456789abcdef0123456789";
process.env.ENCRYPTION_KEY ??= "ci-chave-de-teste";

const raw = rawSql();
const ORG_B = "00000000-0000-0000-0000-0000000000b5";
const ids = {
  adminOx: "50000000-0000-0000-0000-0000000000a1",
  adminB: "50000000-0000-0000-0000-0000000000b1",
  adminB2: "50000000-0000-0000-0000-0000000000b2",
  clientOx: "51000000-0000-0000-0000-0000000000a1",
  clientB: "51000000-0000-0000-0000-0000000000b1",
  roleOx: "52000000-0000-0000-0000-0000000000a1",
  roleB: "52000000-0000-0000-0000-0000000000b1",
  perm: "53000000-0000-0000-0000-000000000001",
  taskOx: "54000000-0000-0000-0000-0000000000a1",
  taskB: "54000000-0000-0000-0000-0000000000b1",
};
const adminOx = makeUser({ id: ids.adminOx, name: "Admin Ox", isAdmin: true, organizationId: OXFORD_ORG_ID });
const adminB = makeUser({ id: ids.adminB, name: "Admin B", isAdmin: true, organizationId: ORG_B });

before(async () => {
  await resetAndMigrate();
  await raw`insert into organizations (id, name, slug) values (${ORG_B}, 'Agência B', 'agencia-b5')`;
  await raw`insert into users (id, name, email, is_admin) values
    (${ids.adminOx}, 'Admin Ox', 'aox5@example.test', true),
    (${ids.adminB}, 'Admin B', 'ab5@example.test', true),
    (${ids.adminB2}, 'Admin B2', 'ab52@example.test', true)`;
  await raw`insert into organization_members (organization_id, user_id, is_admin) values
    (${OXFORD_ORG_ID}, ${ids.adminOx}, true), (${ORG_B}, ${ids.adminB}, true), (${ORG_B}, ${ids.adminB2}, true)`;
  await raw`insert into clients (organization_id, id, name) values
    (${OXFORD_ORG_ID}, ${ids.clientOx}, 'Cliente Ox'), (${ORG_B}, ${ids.clientB}, 'Cliente B')`;
  await raw`insert into permissions (id, key, module, description) values
    (${ids.perm}, 'teste.permissao_2b5', 'teste', 'Permissão de teste')`;
  await raw`insert into roles (organization_id, id, key, name, sector) values
    (${OXFORD_ORG_ID}, ${ids.roleOx}, 'cargo_ox_2b5', 'Cargo Ox', 'operacoes'), (${ORG_B}, ${ids.roleB}, 'cargo_b_2b5', 'Cargo B', 'operacoes')`;
  await raw`insert into role_permissions (organization_id, role_id, permission_id) values
    (${OXFORD_ORG_ID}, ${ids.roleOx}, ${ids.perm})`;
  await raw`insert into tasks (organization_id, id, title, area, created_by, client_id, status) values
    (${OXFORD_ORG_ID}, ${ids.taskOx}, 'Tarefa Ox', 'trafego', ${ids.adminOx}, ${ids.clientOx}, 'concluida'),
    (${ORG_B}, ${ids.taskB}, 'Tarefa B', 'trafego', ${ids.adminB}, ${ids.clientB}, 'concluida')`;
});

after(async () => {
  await raw.end();
  await (db.$client as { end: () => Promise<void> }).end();
});

test("sessão: cargo de outra organização não dá permissão", async () => {
  // Vínculo inválido (dado errado): usuário da B ligado a um cargo da Oxford.
  await raw`insert into user_roles (organization_id, user_id, role_id) values (${ORG_B}, ${ids.adminB2}, ${ids.roleOx})`;
  await raw`insert into user_roles (organization_id, user_id, role_id) values (${ORG_B}, ${ids.adminB2}, ${ids.roleB})`;
  const u = await loadUserById(ids.adminB2);
  assert.ok(u);
  assert.equal(u.organizationId, ORG_B);
  assert.deepEqual(u.roleKeys, ["cargo_b_2b5"]);
  assert.equal(u.permissions.has("teste.permissao_2b5"), false);
});

test("notificações: gravadas na organização informada e lidas só nela", async () => {
  await notifyUsers(ORG_B, [ids.adminB], { kind: "teste", title: "Na B" });
  // Linha "estranha": mesma pessoa, outra organização — não aparece para a B.
  await notifyUsers(OXFORD_ORG_ID, [ids.adminB], { kind: "teste", title: "Na Oxford" });
  const [row] = await raw`select organization_id from notifications where title = 'Na B'`;
  assert.equal(row.organization_id, ORG_B);
  assert.equal(await unreadCount(adminB), 1);
  assert.deepEqual((await listNotifications(adminB)).map((n) => n.title), ["Na B"]);
  await markAllRead(adminB);
  const [ox] = await raw`select read_at from notifications where title = 'Na Oxford'`;
  assert.equal(ox.read_at, null, "marcar como lidas não toca outra organização");
});

test("chat: cada agência só vê e escreve nos próprios clientes", async () => {
  const sent = await sendMessage(adminB, ids.clientB, "Olá B");
  assert.ok(sent.ok);
  const [m] = await raw`select organization_id from chat_messages where body = 'Olá B'`;
  assert.equal(m.organization_id, ORG_B);
  const [r] = await raw`select organization_id from chat_reads where user_id = ${ids.adminB}`;
  assert.equal(r.organization_id, ORG_B);

  const cross = await sendMessage(adminB, ids.clientOx, "Invasão");
  assert.equal(cross.ok, false);

  await sendMessage(adminOx, ids.clientOx, "Olá Ox");
  assert.deepEqual(await listMessages(adminB, ids.clientOx), []);
  assert.deepEqual((await listChatsForUser(adminB)).map((c) => c.clientId), [ids.clientB]);

  const [oxMsg] = await raw`select id from chat_messages where body = 'Olá Ox'`;
  const del = await deleteMessage(adminB, oxMsg.id);
  assert.equal(del.ok, false);
});

test("admin de usuários: não mexe em quem é de outra organização", async () => {
  assert.equal(await isMemberOf(ORG_B, ids.adminOx), false);
  assert.equal(await setMemberActive(ORG_B, ids.adminOx, false), "nao_membro");
  const [u] = await raw`select is_active from users where id = ${ids.adminOx}`;
  assert.equal(u.is_active, true);

  const del = await deleteMember(ORG_B, ids.adminOx);
  assert.equal(del.ok, false);
  const [still] = await raw`select id from users where id = ${ids.adminOx}`;
  assert.ok(still);
});

test("admin de usuários: 'último admin' conta só a própria organização", async () => {
  // A Oxford tem um admin só; a B tem dois. Excluir um da B pode; o da Oxford não.
  const res = await deleteMember(OXFORD_ORG_ID, ids.adminOx);
  assert.equal(res.ok, false);
});

test("convite: nasce na organização, só leva cargos dela e o aceite filia nela", async () => {
  const invite = await createInvitation({
    organizationId: ORG_B,
    email: "novo-b@example.test",
    name: "Novo B",
    roleIds: [ids.roleOx, ids.roleB],
    invitedBy: ids.adminB,
  });
  assert.equal(invite.organizationId, ORG_B);
  const links = await raw`select role_id, organization_id from invitation_roles where invitation_id = ${invite.id}`;
  assert.deepEqual(links.map((l) => l.role_id), [ids.roleB]);
  assert.equal(links[0].organization_id, ORG_B);

  const accepted = await acceptInvitation({ token: invite.token, password: "senhaforte123" });
  assert.ok(accepted.ok);
  const members = await raw`select organization_id from organization_members where user_id = ${accepted.userId}`;
  assert.deepEqual(members.map((m) => m.organization_id), [ORG_B]);
  const roles = await raw`select role_id, organization_id from user_roles where user_id = ${accepted.userId}`;
  assert.deepEqual(roles.map((r) => [r.role_id, r.organization_id]), [[ids.roleB, ORG_B]]);
});

test("Head: SOS e auditoria só em tarefas da própria organização", async () => {
  const cross = await runAsOrg(ORG_B, () =>
    createSos({ taskId: ids.taskOx, area: "trafego", theme: "x", description: null, requesterId: ids.adminB }),
  );
  assert.equal(cross, null);
  const own = await runAsOrg(ORG_B, () =>
    createSos({ taskId: ids.taskB, area: "trafego", theme: "tema B", description: null, requesterId: ids.adminB }),
  );
  assert.ok(own);
  const [row] = await raw`select organization_id from sos_requests where id = ${own.id}`;
  assert.equal(row.organization_id, ORG_B);

  assert.equal(await runAsOrg(OXFORD_ORG_ID, () => getSos(own.id)), null);
  assert.deepEqual(await runAsOrg(OXFORD_ORG_ID, () => listOpenSosForAreas(["trafego"])), []);

  assert.equal(
    await runAsOrg(ORG_B, () => createAudit({ taskId: ids.taskOx, auditorId: ids.adminB, rating: "bom", notes: null })),
    false,
  );
});

test("saúde da carteira: só clientes da organização", async () => {
  const { clients } = await runAsOrg(ORG_B, () => portfolioHealth());
  assert.deepEqual(clients.map((c) => c.clientId), [ids.clientB]);
});

test("vendas: integração Shopify de outra organização não aparece", async () => {
  await raw`insert into client_integrations (organization_id, client_id, platform, external_account_id, status)
    values (${OXFORD_ORG_ID}, ${ids.clientOx}, 'shopify', 'loja-ox.myshopify.com', 'ativa')`;
  assert.equal(await buildSalesBlock(ORG_B, ids.clientOx, []), null);
  assert.ok(await buildSalesBlock(OXFORD_ORG_ID, ids.clientOx, []));
});

test("credenciais globais: gravadas e lidas como da Oxford", async () => {
  await savePlatformCredential({
    platform: "meta_ads",
    credential: "token-falso",
    accountLabel: null,
    updatedBy: ids.adminOx,
  });
  const [row] = await raw`select organization_id from platform_credentials where platform = 'meta_ads'`;
  assert.equal(row.organization_id, OXFORD_ORG_ID);
  assert.ok(await getPlatformCredential("meta_ads"));
});

test("admin de usuários: conta em duas organizações não é alterada por uma delas", async () => {
  await raw`insert into organization_members (organization_id, user_id, is_admin) values (${OXFORD_ORG_ID}, ${ids.adminB2}, true)`;
  assert.equal(await memberStatus(ORG_B, ids.adminB2), "outra_org");
  assert.equal(await setMemberActive(ORG_B, ids.adminB2, false), "outra_org");
  const [u] = await raw`select is_active from users where id = ${ids.adminB2}`;
  assert.equal(u.is_active, true);
  assert.equal((await deleteMember(ORG_B, ids.adminB2)).ok, false);
  await raw`delete from organization_members where organization_id = ${OXFORD_ORG_ID} and user_id = ${ids.adminB2}`;
});
