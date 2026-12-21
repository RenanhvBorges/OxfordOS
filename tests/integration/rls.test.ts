/**
 * Fase 2c — RLS. Conecta direto como `oxfordos_app` (papel que o app usará a
 * partir da 2d: sem BYPASSRLS e sem ser dono das tabelas) e confere que o
 * banco, sozinho, isola as organizações. Seeds e asserções de bastidor usam a
 * conexão de superusuário (`raw`), que não passa pelo RLS.
 */
import { resetAndMigrate, rawSql, appRoleDatabaseUrl } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { readFileSync } from "node:fs";
import { OXFORD_ORG_ID, GLOBAL_TABLES } from "@/db/schema";

const ORG_B = "00000000-0000-0000-0000-0000000000b2";
const CLI_OX = "71000000-0000-0000-0000-0000000000a1";
const CLI_B = "71000000-0000-0000-0000-0000000000b1";
const CU_OX = "72000000-0000-0000-0000-0000000000a1";
const CU_B = "72000000-0000-0000-0000-0000000000b1";

const raw = rawSql();
let app: postgres.Sql;

/** Roda `fn` como o app: transação com app.org_id marcado (como o withTenant). */
async function asOrg<T>(orgId: string | null, fn: (tx: postgres.TransactionSql) => Promise<T>) {
  return app.begin(async (tx) => {
    if (orgId !== null) await tx`select set_config('app.org_id', ${orgId}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

before(async () => {
  await resetAndMigrate();
  app = postgres(appRoleDatabaseUrl(), { max: 1, prepare: false, onnotice: () => {} });
  await raw`insert into organizations (id, name, slug) values (${ORG_B}, 'Agência B', 'agencia-b')`;
  await raw`insert into clients (id, organization_id, name) values
    (${CLI_OX}, ${OXFORD_ORG_ID}, 'Cliente Oxford'), (${CLI_B}, ${ORG_B}, 'Cliente B')`;
  await raw`insert into client_users (id, organization_id, client_id, name, email, access_token_hash) values
    (${CU_OX}, ${OXFORD_ORG_ID}, ${CLI_OX}, 'Contato Ox', 'ox@example.test', 'hash-ox'),
    (${CU_B}, ${ORG_B}, ${CLI_B}, 'Contato B', 'b@example.test', 'hash-b')`;
  await raw`insert into client_sessions (organization_id, client_user_id, token, expires_at) values
    (${ORG_B}, ${CU_B}, 'sessao-b', now() + interval '1 day')`;
  await raw`insert into client_magic_links (organization_id, client_user_id, token, expires_at) values
    (${ORG_B}, ${CU_B}, 'link-b', now() + interval '1 day')`;
  await raw`insert into invitations (organization_id, email, name, token, expires_at) values
    (${ORG_B}, 'novo@example.test', 'Novo', 'convite-b', now() + interval '1 day')`;
  await raw`insert into client_integrations (organization_id, client_id, platform, external_account_id) values
    (${OXFORD_ORG_ID}, ${CLI_OX}, 'shopify', 'loja.myshopify.com'),
    (${ORG_B}, ${CLI_B}, 'shopify', 'loja.myshopify.com')`;
});

after(async () => {
  await app?.end();
  await raw.end();
});

test("toda tabela com organization_id tem RLS ligado (sem FORCE) e a política; globais não", async () => {
  const rows = await raw<
    { table: string; tenant: boolean; rls: boolean; force: boolean; policies: string[] }[]
  >`
    select c.relname as table,
      exists (select 1 from information_schema.columns col
              where col.table_schema = 'public' and col.table_name = c.relname
                and col.column_name = 'organization_id') as tenant,
      c.relrowsecurity as rls, c.relforcerowsecurity as force,
      coalesce((select array_agg(p.polname::text) from pg_policy p where p.polrelid = c.oid), '{}') as policies
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'`;
  const isGlobal = (t: string) => (GLOBAL_TABLES as readonly string[]).includes(t);
  const tenant = rows.filter((r) => !isGlobal(r.table));
  assert.ok(tenant.length >= 40, `esperava 40+ tabelas da organização, veio ${tenant.length}`);
  for (const r of tenant) {
    assert.equal(r.tenant, true, `${r.table}: fora de GLOBAL_TABLES e sem organization_id`);
    assert.equal(r.rls, true, `${r.table}: RLS desligado`);
    assert.equal(r.force, false, `${r.table}: FORCE ligado (quebraria a conexão do dono)`);
    assert.deepEqual(r.policies, ["isolamento_por_organizacao"], `${r.table}: política`);
  }
  // Globais (inclusive organization_members, que tem organization_id mas é a
  // própria filiação, lida pelo login antes de haver organização) ficam sem RLS.
  for (const r of rows.filter((x) => isGlobal(x.table))) {
    assert.equal(r.rls, false, `${r.table}: tabela global não deve ter RLS`);
    assert.deepEqual(r.policies, [], `${r.table}: tabela global com política`);
  }
});

test("2e: default de organization_id é a org da transação em toda tabela tenant (nunca a Oxford fixa)", async () => {
  const rows = await raw<{ table: string; def: string | null }[]>`
    select c.table_name as table, c.column_default as def
    from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'organization_id'`;
  const tenant = rows.filter((r) => !(GLOBAL_TABLES as readonly string[]).includes(r.table));
  assert.ok(tenant.length >= 40);
  for (const r of tenant) {
    assert.match(r.def ?? "", /current_setting\('app\.org_id'(::text)?, true\)/, `${r.table}: default`);
    assert.doesNotMatch(r.def ?? "", new RegExp(OXFORD_ORG_ID), `${r.table}: default ainda é a Oxford`);
  }
  // Sem org marcada, o papel do app não grava: o WITH CHECK do RLS barra antes
  // do NOT NULL (42501). Como dono, a falha é o NOT NULL (23502, em organizacoes.test.ts).
  await assert.rejects(
    asOrg(null, (tx) => tx`insert into tasks (title, area) values ('x', 'geral')`),
    { code: "42501" },
  );
});

test("papel do app: sem superusuário, sem BYPASSRLS e não é dono de nenhuma tabela", async () => {
  const [role] = await raw<{ rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean }[]>`
    select rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname = 'oxfordos_app'`;
  assert.deepEqual(role, { rolsuper: false, rolbypassrls: false, rolcreaterole: false });
  const [{ n }] = await raw<{ n: number }[]>`
    select count(*)::int as n from pg_tables where schemaname = 'public' and tableowner = 'oxfordos_app'`;
  assert.equal(n, 0);
});

test("sem organização marcada o app não vê nem grava nada", async () => {
  const vistos = await asOrg(null, (tx) => tx`select id from clients`);
  assert.equal(vistos.length, 0);
  // app.org_id vazio ('' vira NULL pelo nullif) também não casa com nada.
  const vazio = await asOrg("", (tx) => tx`select id from clients`);
  assert.equal(vazio.length, 0);
  await assert.rejects(
    asOrg(null, (tx) => tx`insert into clients (name) values ('Sem org')`),
    { code: "42501" },
  );
});

test("com a organização marcada, o app só vê e altera as linhas dela", async () => {
  const doB = await asOrg(ORG_B, (tx) => tx`select id from clients`);
  assert.deepEqual(doB.map((r) => r.id), [CLI_B]);
  const daOx = await asOrg(OXFORD_ORG_ID, (tx) => tx`select id from clients`);
  assert.deepEqual(daOx.map((r) => r.id), [CLI_OX]);

  // UPDATE/DELETE na linha de outra organização não acham a linha (0 linhas).
  const upd = await asOrg(ORG_B, (tx) => tx`update clients set name = 'invadido' where id = ${CLI_OX}`);
  assert.equal(upd.count, 0);
  const del = await asOrg(ORG_B, (tx) => tx`delete from client_users where id = ${CU_OX}`);
  assert.equal(del.count, 0);
  const [{ name }] = await raw`select name from clients where id = ${CLI_OX}`;
  assert.equal(name, "Cliente Oxford");
});

test("WITH CHECK: não grava nem move linha para outra organização", async () => {
  await assert.rejects(
    asOrg(ORG_B, (tx) => tx`insert into clients (organization_id, name) values (${OXFORD_ORG_ID}, 'Intruso')`),
    { code: "42501" },
  );
  // Desde a 2e, insert sem organization_id pega a org da transação (B), não a Oxford.
  const [semOrg] = await asOrg(ORG_B, (tx) =>
    tx`insert into clients (name) values ('Default do contexto') returning id, organization_id`,
  );
  assert.equal(semOrg.organization_id, ORG_B);
  await raw`delete from clients where id = ${semOrg.id}`;
  await assert.rejects(
    asOrg(ORG_B, (tx) => tx`update clients set organization_id = ${OXFORD_ORG_ID} where id = ${CLI_B}`),
    { code: "42501" },
  );
  const ok = await asOrg(ORG_B, (tx) => tx`insert into clients (organization_id, name) values (${ORG_B}, 'Novo B') returning id`);
  assert.equal(ok.length, 1);
  await raw`delete from clients where id = ${ok[0].id}`;
});

test("cascata de FK continua funcionando para o app (apagar cliente leva os contatos)", async () => {
  const [c] = await raw`insert into clients (organization_id, name) values (${ORG_B}, 'Temporário') returning id`;
  await raw`insert into client_users (organization_id, client_id, name, email) values (${ORG_B}, ${c.id}, 'T', 't@example.test')`;
  const del = await asOrg(ORG_B, (tx) => tx`delete from clients where id = ${c.id}`);
  assert.equal(del.count, 1);
  const [{ n }] = await raw`select count(*)::int as n from client_users where client_id = ${c.id}`;
  assert.equal(n, 0);
});

test("buscas de sistema: o app descobre a organização do token sem org marcada", async () => {
  const [r] = await asOrg(null, (tx) => tx`
    select public.org_of_client_access_token('hash-b') as acesso,
           public.org_of_client_magic_link('link-b') as link,
           public.org_of_client_session('sessao-b') as sessao,
           public.org_of_invitation('convite-b') as convite,
           public.org_of_client_session('nao-existe') as inexistente`);
  assert.deepEqual(r, { acesso: ORG_B, link: ORG_B, sessao: ORG_B, convite: ORG_B, inexistente: null });
  const donos = await asOrg(null, (tx) => tx`
    select organization_id, client_id from public.shopify_shop_owners('loja.myshopify.com') order by client_id`);
  assert.deepEqual(
    donos.map((d) => [d.organization_id, d.client_id]),
    [[OXFORD_ORG_ID, CLI_OX], [ORG_B, CLI_B]],
  );
});

test("buscas de sistema: só o papel do app executa (PUBLIC não)", async () => {
  const fns = [
    "public.org_of_client_access_token(text)",
    "public.org_of_client_magic_link(text)",
    "public.org_of_client_session(text)",
    "public.org_of_invitation(text)",
    "public.shopify_shop_owners(text)",
  ];
  await raw`drop role if exists rls_teste_intruso`;
  await raw`create role rls_teste_intruso nologin`;
  try {
    for (const fn of fns) {
      const [{ app: podeApp, intruso, definer }] = await raw`
        select has_function_privilege('oxfordos_app', ${fn}, 'execute') as app,
               has_function_privilege('rls_teste_intruso', ${fn}, 'execute') as intruso,
               (select prosecdef from pg_proc where oid = ${fn}::regprocedure) as definer`;
      assert.equal(podeApp, true, `${fn}: app sem EXECUTE`);
      assert.equal(intruso, false, `${fn}: PUBLIC com EXECUTE`);
      assert.equal(definer, true, `${fn}: não é SECURITY DEFINER`);
    }
  } finally {
    await raw`drop role rls_teste_intruso`;
  }
});

test("logs imutáveis: o app não tem privilégio de UPDATE nem DELETE", async () => {
  for (const t of ["approval_log", "agent_action_log"]) {
    const [p] = await raw`
      select has_table_privilege('oxfordos_app', ${t}, 'insert') as ins,
             has_table_privilege('oxfordos_app', ${t}, 'update') as upd,
             has_table_privilege('oxfordos_app', ${t}, 'delete') as del`;
    assert.deepEqual(p, { ins: true, upd: false, del: false }, t);
  }
  await assert.rejects(
    asOrg(ORG_B, (tx) => tx`update approval_log set comment = 'x'`),
    { code: "42501" },
  );
});

test("tabela nova criada por quem migra já nasce com DML para o app (privilégio padrão)", async () => {
  await raw`create table public.rls_tabela_futura (id int)`;
  try {
    const [p] = await raw`
      select has_table_privilege('oxfordos_app', 'public.rls_tabela_futura', 'select') as sel,
             has_table_privilege('oxfordos_app', 'public.rls_tabela_futura', 'insert') as ins`;
    assert.deepEqual(p, { sel: true, ins: true });
  } finally {
    await raw`drop table public.rls_tabela_futura`;
  }
});

test("o app não faz DDL (não cria nem apaga tabela)", async () => {
  await assert.rejects(app`create table invasao (id int)`, { code: "42501" });
  await assert.rejects(app`drop table clients`, { code: "42501" });
});

test("a migração 0028 é idempotente (rodar de novo não falha nem muda o papel)", async () => {
  const sqlText = readFileSync("src/db/migrations/0028_rls_papel_app.sql", "utf8");
  await raw.begin(async (tx) => {
    for (const stmt of sqlText.split("--> statement-breakpoint")) {
      if (stmt.trim()) await tx.unsafe(stmt);
    }
  });
  const [role] = await raw`select rolbypassrls, rolcanlogin from pg_roles where rolname = 'oxfordos_app'`;
  // O login dado pelo helper de teste continua (a 0028 não mexe em papel existente).
  assert.deepEqual(role, { rolbypassrls: false, rolcanlogin: true });
});
