import { resetAndMigrateFirst, migrateRemaining, rawSql } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/db";
import { GLOBAL_TABLES, OXFORD_ORG_ID, clients } from "@/db/schema";
import { withTenant } from "@/lib/db/tenant";
import { currentOrgId, runAsOrg } from "@/lib/tenant-context";
import { lockTeam, updateMembership } from "@/lib/org-members";
import { loadUserById } from "@/lib/session";
import { deleteMember, setMemberActive, setMemberRoles } from "@/lib/users";
import { acceptInvitation, createInvitation } from "@/lib/invitations";
import { listActiveUsers, listCollaborators } from "@/lib/queries";
import { getPlatformCredential, savePlatformCredential } from "@/lib/ads/credentials";
import { setClientTeam } from "@/lib/client-service";
import { addTaskLink } from "@/lib/task-service";

// Fase 2f: a filiação (organization_members) é a fonte de verdade de
// admin/ativo, por organização; mudanças de equipe são atômicas e nunca deixam
// a organização sem admin; cargos e credenciais são únicos por organização.
process.env.BETTER_AUTH_SECRET ??= "teste-local-0123456789abcdef0123456789";
process.env.ENCRYPTION_KEY ??= "ci-chave-de-teste";

const raw = rawSql();
const ORG_B = "00000000-0000-0000-0000-0000000000f2";
const u = (n: string) => `70000000-0000-0000-0000-0000000000${n}`;
const ids = {
  adminOx: u("a1"),
  desativadoOx: u("a2"),
  exAdminOx: u("a3"),
  semFiliacao: u("a4"),
  adminB1: u("b1"),
  adminB2: u("b2"),
  pessoaB: u("b3"),
  duasOrgs: u("c1"),
  roleCeoOx: "72000000-0000-0000-0000-0000000000a1",
  roleCeoB: "72000000-0000-0000-0000-0000000000b1",
  rolePmB: "72000000-0000-0000-0000-0000000000b2",
  clientB: "71000000-0000-0000-0000-0000000000b1",
  taskB: "74000000-0000-0000-0000-0000000000b1",
};

const flags = async (userId: string, orgId: string) => {
  const [m] = await raw`select is_admin, is_active from organization_members where user_id = ${userId} and organization_id = ${orgId}`;
  return m ? { admin: m.is_admin, ativo: m.is_active } : null;
};
const legacy = async (userId: string) => {
  const [r] = await raw`select is_admin, is_active from users where id = ${userId}`;
  return { admin: r.is_admin, ativo: r.is_active };
};
/** Volta a org B ao estado inicial: dois admins ativos e uma pessoa comum. */
const resetB = async () => {
  await raw`update organization_members set is_active = true, is_admin = (user_id in (${ids.adminB1}, ${ids.adminB2})) where organization_id = ${ORG_B} and user_id <> ${ids.duasOrgs}`;
  await raw`delete from user_roles where organization_id = ${ORG_B}`;
};

/** Roda sem o modo estrito dos testes, como em produção. */
const comoEmProducao = async <T,>(fn: () => Promise<T>) => {
  const antes = process.env.TENANT_STRICT;
  process.env.TENANT_STRICT = "false";
  try {
    return await fn();
  } finally {
    process.env.TENANT_STRICT = antes;
  }
};
let orgPadraoSoComOxford: string;

before(async () => {
  // Banco como a 2e deixa (0000–0031), com filiações defasadas de propósito.
  await resetAndMigrateFirst(32);
  await raw`insert into users (id, name, email, is_admin, is_active) values
    (${ids.adminOx}, 'Admin Ox', 'admin-ox@example.test', true, true),
    (${ids.desativadoOx}, 'Desativado', 'desativado@example.test', false, false),
    (${ids.exAdminOx}, 'Ex-admin', 'ex-admin@example.test', false, true),
    (${ids.semFiliacao}, 'Sem filiação', 'sem@example.test', true, true)`;
  await raw`insert into organization_members (organization_id, user_id, is_admin, is_active) values
    (${OXFORD_ORG_ID}, ${ids.adminOx}, true, true),
    (${OXFORD_ORG_ID}, ${ids.desativadoOx}, false, true),
    (${OXFORD_ORG_ID}, ${ids.exAdminOx}, true, true)`;
  await raw`insert into platform_credentials (organization_id, platform, credential_cipher) values (${OXFORD_ORG_ID}, 'google_ads', 'cifra-antiga')`;
  await migrateRemaining();
  orgPadraoSoComOxford = await comoEmProducao(currentOrgId);

  await raw`insert into organizations (id, name, slug) values (${ORG_B}, 'Agência B', 'agencia-b-2f')`;
  await raw`insert into users (id, name, email, is_admin) values
    (${ids.adminB1}, 'Admin B1', 'b1@example.test', true),
    (${ids.adminB2}, 'Admin B2', 'b2@example.test', true),
    (${ids.pessoaB}, 'Pessoa B', 'b3@example.test', false),
    (${ids.duasOrgs}, 'Duas orgs', 'duas@example.test', false)`;
  await raw`insert into organization_members (organization_id, user_id, is_admin, created_at) values
    (${ORG_B}, ${ids.adminB1}, true, now()), (${ORG_B}, ${ids.adminB2}, true, now()), (${ORG_B}, ${ids.pessoaB}, false, now()),
    (${OXFORD_ORG_ID}, ${ids.duasOrgs}, false, now() - interval '2 days'), (${ORG_B}, ${ids.duasOrgs}, true, now())`;
  await raw`insert into roles (organization_id, id, key, name, sector) values
    (${OXFORD_ORG_ID}, ${ids.roleCeoOx}, 'ceo', 'CEO', 'c_level'),
    (${ORG_B}, ${ids.roleCeoB}, 'ceo', 'CEO', 'c_level'),
    (${ORG_B}, ${ids.rolePmB}, 'pm', 'PM', 'operacoes')`;
  await raw`insert into clients (organization_id, id, name) values (${ORG_B}, ${ids.clientB}, 'Cliente B')`;
  await raw`insert into tasks (organization_id, id, title, area, created_by, client_id) values
    (${ORG_B}, ${ids.taskB}, 'Tarefa B', 'trafego', ${ids.adminB1}, ${ids.clientB})`;
});

after(async () => {
  await raw.end();
  await (db.$client as { end: () => Promise<void> }).end();
});

test("migração: filiação defasada é corrigida (desativado não volta ativo) e a ausente nasce na Oxford", async () => {
  assert.deepEqual(await flags(ids.adminOx, OXFORD_ORG_ID), { admin: true, ativo: true });
  assert.deepEqual(await flags(ids.desativadoOx, OXFORD_ORG_ID), { admin: false, ativo: false });
  assert.deepEqual(await flags(ids.exAdminOx, OXFORD_ORG_ID), { admin: false, ativo: true });
  assert.deepEqual(await flags(ids.semFiliacao, OXFORD_ORG_ID), { admin: true, ativo: true });
});

test("sessão: vale a filiação, não a cópia em users", async () => {
  await raw`update users set is_admin = true where id = ${ids.pessoaB}`;
  assert.equal((await loadUserById(ids.pessoaB))?.isAdmin, false);
  await raw`update users set is_admin = false where id = ${ids.pessoaB}`;
  await raw`update organization_members set is_active = false where user_id = ${ids.pessoaB}`;
  assert.equal((await loadUserById(ids.pessoaB))?.isActive, false);
  await resetB();
});

test("sessão: sem filiação não há acesso, e nenhuma é criada", async () => {
  const [novo] = await raw`insert into users (name, email, is_admin) values ('Órfão', 'orfao@example.test', true) returning id`;
  assert.equal(await loadUserById(novo.id), null);
  assert.equal(await flags(novo.id, OXFORD_ORG_ID), null);
});

test("pessoa em duas organizações: admin e ativo valem por organização", async () => {
  const naOx = await loadUserById(ids.duasOrgs, OXFORD_ORG_ID);
  const naB = await loadUserById(ids.duasOrgs, ORG_B);
  assert.deepEqual([naOx?.isAdmin, naB?.isAdmin], [false, true]);
  // Sem organização: a filiação ativa mais antiga.
  assert.equal((await loadUserById(ids.duasOrgs))?.organizationId, OXFORD_ORG_ID);

  // A Oxford desativa: a pessoa segue na B, e só na B.
  assert.equal(await setMemberActive(OXFORD_ORG_ID, ids.duasOrgs, false), "ok");
  assert.equal((await loadUserById(ids.duasOrgs, ORG_B))?.isActive, true);
  assert.equal((await loadUserById(ids.duasOrgs))?.organizationId, ORG_B);
  // Cópia para rollback: o mais restrito das duas.
  assert.deepEqual(await legacy(ids.duasOrgs), { admin: false, ativo: false });

  await setMemberActive(OXFORD_ORG_ID, ids.duasOrgs, true);
  assert.deepEqual(await legacy(ids.duasOrgs), { admin: false, ativo: true });
  // Excluir a conta (global) por uma delas continua barrado.
  assert.equal((await deleteMember(ORG_B, ids.duasOrgs)).ok, false);
});

test("equipe: quem não é membro não é alterado por outra organização", async () => {
  assert.equal(await setMemberActive(ORG_B, ids.adminOx, false), "nao_membro");
  assert.equal(await setMemberRoles(ORG_B, ids.adminOx, [ids.roleCeoB]), "nao_membro");
  assert.deepEqual(await flags(ids.adminOx, OXFORD_ORG_ID), { admin: true, ativo: true });
});

test("cargos: troca atômica, só cargos da organização, e recalcula admin", async () => {
  await resetB();
  // Cargo de CEO da Oxford não vale na B.
  assert.equal(await setMemberRoles(ORG_B, ids.pessoaB, [ids.roleCeoOx, ids.rolePmB]), "ok");
  let cargos = await raw`select role_id from user_roles where user_id = ${ids.pessoaB}`;
  assert.deepEqual(cargos.map((c) => c.role_id), [ids.rolePmB]);
  assert.deepEqual(await flags(ids.pessoaB, ORG_B), { admin: false, ativo: true });

  assert.equal(await setMemberRoles(ORG_B, ids.pessoaB, [ids.roleCeoB]), "ok");
  cargos = await raw`select role_id from user_roles where user_id = ${ids.pessoaB}`;
  assert.deepEqual(cargos.map((c) => c.role_id), [ids.roleCeoB]);
  assert.deepEqual(await flags(ids.pessoaB, ORG_B), { admin: true, ativo: true });
  assert.deepEqual(await legacy(ids.pessoaB), { admin: true, ativo: true });
  await resetB();
});

test("último admin: não dá para desativar, tirar o cargo nem excluir", async () => {
  await resetB();
  await raw`update organization_members set is_admin = false where organization_id = ${ORG_B} and user_id in (${ids.adminB2}, ${ids.duasOrgs})`;
  assert.equal(await setMemberActive(ORG_B, ids.adminB1, false), "ultimo_admin");
  assert.equal(await setMemberRoles(ORG_B, ids.adminB1, [ids.rolePmB]), "ultimo_admin");
  assert.equal((await deleteMember(ORG_B, ids.adminB1)).ok, false);
  assert.deepEqual(await flags(ids.adminB1, ORG_B), { admin: true, ativo: true });
  const cargos = await raw`select 1 from user_roles where user_id = ${ids.adminB1}`;
  assert.equal(cargos.length, 0, "a troca recusada não pode deixar cargo gravado");
  await raw`update organization_members set is_admin = true where organization_id = ${ORG_B} and user_id = ${ids.duasOrgs}`;
  await resetB();
});

test("último admin: duas mudanças ao mesmo tempo esperam uma pela outra", async () => {
  await resetB();
  await raw`update organization_members set is_admin = false where organization_id = ${ORG_B} and user_id = ${ids.duasOrgs}`;
  let terminou = false;
  let pendente!: Promise<string>;
  // Outra transação do app (o 2º admin) está no meio de desativar o B1.
  await db.transaction(async (tx) => {
    await lockTeam(tx, ORG_B);
    await updateMembership(tx, ORG_B, ids.adminB1, { isActive: false });
    pendente = setMemberActive(ORG_B, ids.adminB2, false).then((r) => ((terminou = true), r));
    // A trava não segura inserts do app na mesma organização (a FK usa a mesma linha).
    await withTenant(ORG_B, async (t) => {
      await t.execute("set local lock_timeout = '2s'");
      await t.insert(clients).values({ organizationId: ORG_B, name: "Durante a trava" });
    });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(terminou, false, "a 2ª mudança precisa esperar a 1ª");
  });
  assert.equal(await pendente, "ultimo_admin");
  assert.deepEqual(await flags(ids.adminB2, ORG_B), { admin: true, ativo: true });
  await raw`update organization_members set is_admin = true where organization_id = ${ORG_B} and user_id = ${ids.duasOrgs}`;
  await resetB();
});

const convidar = (email: string, roleIds: string[]) =>
  createInvitation({ organizationId: ORG_B, email, name: "Convidado", roleIds, invitedBy: ids.adminB1 });

test("convite: falha no meio não deixa conta sem cargo, e o link continua valendo", async () => {
  const invite = await convidar("atomico@example.test", [ids.roleCeoB]);
  await raw.unsafe(`create function falha_teste() returns trigger language plpgsql as $$ begin raise exception 'falha simulada'; end $$;
    create trigger falha_teste before insert on user_roles for each row execute function falha_teste()`);
  try {
    await assert.rejects(acceptInvitation({ token: invite.token, password: "senhaforte123" }));
  } finally {
    await raw.unsafe("drop trigger falha_teste on user_roles; drop function falha_teste()");
  }
  assert.equal((await raw`select 1 from users where email = 'atomico@example.test'`).length, 0);

  const ok = await acceptInvitation({ token: invite.token, password: "senhaforte123" });
  assert.ok(ok.ok);
  assert.deepEqual(await flags(ok.userId, ORG_B), { admin: true, ativo: true });
  assert.equal((await raw`select 1 from accounts where user_id = ${ok.userId}`).length, 1);
  // Já aceito: não vale de novo.
  assert.equal((await acceptInvitation({ token: invite.token, password: "senhaforte123" })).ok, false);
});

test("convite: aceites simultâneos criam uma conta só", async () => {
  const mesmo = await convidar("corrida@example.test", [ids.rolePmB]);
  const r1 = await Promise.all([1, 2, 3].map(() => acceptInvitation({ token: mesmo.token, password: "senhaforte123" })));
  assert.equal(r1.filter((r) => r.ok).length, 1);

  // Dois convites para o mesmo e-mail: o 2º recebe a mensagem, não um erro cru.
  const [c1, c2] = [await convidar("dois@example.test", []), await convidar("dois@example.test", [])];
  const r2 = await Promise.all([c1, c2].map((c) => acceptInvitation({ token: c.token, password: "senhaforte123" })));
  assert.equal(r2.filter((r) => r.ok).length, 1);
  assert.match(r2.map((r) => (r.ok ? "" : r.error)).join(""), /Já existe um usuário/);
});

test("telas: admin/ativo vêm da filiação na organização atual", async () => {
  await resetB();
  await raw`update organization_members set is_active = false where organization_id = ${ORG_B} and user_id = ${ids.pessoaB}`;
  const lista = await runAsOrg(ORG_B, () => listCollaborators());
  const linha = (id: string) => lista.find((c) => c.id === id);
  assert.equal(linha(ids.pessoaB)?.isActive, false);
  assert.equal(linha(ids.duasOrgs)?.isAdmin, true);
  assert.equal(linha(ids.adminOx), undefined);
  const ativos = (await runAsOrg(ORG_B, () => listActiveUsers())).map((x) => x.id);
  assert.ok(ativos.includes(ids.adminB1) && !ativos.includes(ids.pessoaB));
  const naOx = await runAsOrg(OXFORD_ORG_ID, () => listCollaborators());
  assert.equal(naOx.find((c) => c.id === ids.duasOrgs)?.isAdmin, false);
  await resetB();
});

test("únicos: duas agências têm o mesmo cargo e a mesma plataforma; a credencial antiga sobrevive", async () => {
  // Os dois cargos "ceo" do before() já provam roles; aqui, a credencial.
  await raw`insert into platform_credentials (organization_id, platform, credential_cipher) values (${ORG_B}, 'google_ads', 'cifra-b')`;
  assert.equal((await getPlatformCredential("google_ads"))?.credentialCipher, "cifra-antiga");
  for (const credential of ["um", "dois"]) {
    await savePlatformCredential({ platform: "google_ads", credential, accountLabel: credential, updatedBy: ids.adminOx });
  }
  const linhas = await raw`select organization_id, account_label from platform_credentials where platform = 'google_ads' order by organization_id`;
  assert.deepEqual(linhas.map((l) => [l.organization_id, l.account_label]), [[OXFORD_ORG_ID, "dois"], [ORG_B, null]]);
});

test("únicos: toda unicidade sem organização é conhecida e justificada", async () => {
  // Um único sem organization_id vale para todas as agências. Só é seguro quando
  // é token (busca sem organização) ou parte de um pai que já é da organização
  // (cliente, cargo, agente…). Índice novo fora da lista: inclua organization_id.
  const rows = await raw<{ tabela: string; colunas: string[] }[]>`
    select c.relname as tabela, array_agg(a.attname::text order by a.attname) as colunas
    from pg_index x
    join pg_class c on c.oid = x.indrelid
    join pg_attribute a on a.attrelid = c.oid and a.attnum = any(x.indkey)
    where x.indisunique and c.relnamespace = 'public'::regnamespace
      and exists (select 1 from pg_attribute o where o.attrelid = c.oid and o.attname = 'organization_id')
    group by c.relname, x.indexrelid`;
  const semOrg = rows
    .filter((r) => !(GLOBAL_TABLES as readonly string[]).includes(r.tabela))
    .filter((r) => !r.colunas.includes("organization_id") && r.colunas.join() !== "id")
    .map((r) => `${r.tabela}(${r.colunas.join()})`)
    .sort();
  const porToken = [
    "client_magic_links(token)",
    "client_sessions(token)",
    "client_users(access_token_hash)",
    "invitations(token)",
  ];
  const porPaiDaOrganizacao = [
    "agent_clients(agent_id,client_id)",
    "agent_memories(agent_id)",
    "chat_reads(client_id,user_id)",
    "client_document_versions(document_id,version)",
    "client_documents(client_id,path)",
    "client_integrations(client_id,external_account_id,platform)",
    "client_members(client_id,user_id)",
    "client_onboarding_steps(task_id)",
    "client_onboardings(client_id)",
    "client_users(client_id,email)",
    "invitation_roles(invitation_id,role_id)",
    "role_permissions(permission_id,role_id)",
    "tasks(due_date,recurrence_parent_id)",
    "user_roles(role_id,user_id)",
  ];
  assert.deepEqual(semOrg, [...porToken, ...porPaiDaOrganizacao].sort());
});

test("contexto: sem organização, só cai na Oxford enquanto ela for a única", async () => {
  assert.equal(orgPadraoSoComOxford, OXFORD_ORG_ID);
  await assert.rejects(comoEmProducao(currentOrgId), /sem organização/);
});

test("equipe do cliente e link de tarefa: gravados na organização, só com membros dela", async () => {
  await setClientTeam(ORG_B, ids.clientB, [ids.adminB1, ids.adminB1, ids.pessoaB, ids.adminOx], ids.adminB1);
  const equipe = await raw`select user_id, organization_id from client_members where client_id = ${ids.clientB} order by user_id`;
  assert.deepEqual(equipe.map((e) => [e.user_id, e.organization_id]), [[ids.adminB1, ORG_B], [ids.pessoaB, ORG_B]]);
  await setClientTeam(ORG_B, ids.clientB, [], ids.adminB1);
  assert.equal((await raw`select 1 from client_members where client_id = ${ids.clientB}`).length, 0);

  await runAsOrg(ORG_B, () => addTaskLink(ids.taskB, "https://example.test/doc", null, ids.adminB1));
  const [link] = await raw`select organization_id, url from task_links where task_id = ${ids.taskB}`;
  assert.deepEqual([link.organization_id, link.url], [ORG_B, "https://example.test/doc"]);
});
