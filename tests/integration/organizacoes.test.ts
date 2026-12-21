import { rawSql, resetAndMigrateFirst, migrateRemaining } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { is } from "drizzle-orm";
import * as schema from "@/db/schema";
import { GLOBAL_TABLES, OXFORD_ORG_ID } from "@/db/schema";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Simula o banco de produção ANTES da Fase 2 (migrações 0000–0023), com
 * dados, e aplica as migrações novas como o deploy faria.
 */
const MIGRATIONS_DIR = path.join(process.cwd(), "src/db/migrations");
const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_DIR, "meta/_journal.json"), "utf8")) as {
  entries: { idx: number; tag: string }[];
};
const MIGRATIONS_BEFORE_ORGS = journal.entries.findIndex((e) => e.tag === "0024_organizacoes");
const sql = rawSql();
const ids = {
  admin: "10000000-0000-0000-0000-000000000001",
  inativo: "10000000-0000-0000-0000-000000000002",
  cliente: "20000000-0000-0000-0000-000000000001",
};

before(async () => {
  assert.ok(MIGRATIONS_BEFORE_ORGS > 0, "migração 0024_organizacoes não encontrada no journal");
  await resetAndMigrateFirst(MIGRATIONS_BEFORE_ORGS);
  const s = rawSql();
  try {
    await s`insert into users (id, name, email, is_admin) values (${ids.admin}, 'Admin', 'admin@example.test', true)`;
    await s`insert into users (id, name, email, is_active) values (${ids.inativo}, 'Ex', 'ex@example.test', false)`;
    await s`insert into roles (key, name, sector) values ('pm', 'PM', 'operacoes')`;
    await s`insert into clients (id, name, pm_id) values (${ids.cliente}, 'Cliente', ${ids.admin})`;
    await s`insert into tasks (title, client_id, created_by) values ('Tarefa', ${ids.cliente}, ${ids.admin})`;
    const [d] = await s`insert into deliverables (client_id, title) values (${ids.cliente}, 'Peça') returning id`;
    await s`insert into approval_log (deliverable_id, decision) values (${d.id}, 'aprovado')`;
    await s`
      insert into agent_action_log
        (agent_id, agent_name, origin, owner_user_id, client_id, client_name, platform,
         account_id, object_type, object_id, action, status)
      values (${ids.admin}, 'Agente', 'chat', ${ids.admin}, ${ids.cliente}, 'Cliente', 'meta', 'act_1', 'campaign', 'c1', 'pausar', 'ok')`;
  } finally {
    await s.end();
  }
  await migrateRemaining();
});

after(async () => {
  await sql.end();
});

const allTables = () =>
  (Object.values(schema) as unknown[])
    .filter((v): v is PgTable => is(v, PgTable))
    .map((t) => getTableConfig(t).name);
const tenantTables = () => allTables().filter((n) => !(GLOBAL_TABLES as readonly string[]).includes(n));

test("todo nome em GLOBAL_TABLES é uma tabela real do schema", () => {
  const nomes = new Set(allTables());
  for (const g of GLOBAL_TABLES) assert.ok(nomes.has(g), `${g} não existe no schema`);
});

test("organização Oxford criada com o id fixo", async () => {
  const rows = await sql`select id, slug, status from organizations`;
  assert.deepEqual(rows.map((r) => ({ ...r })), [{ id: OXFORD_ORG_ID, slug: "oxford", status: "ativa" }]);
});

test("usuários existentes viram membros da Oxford, com admin/ativo copiados", async () => {
  const rows = await sql`select user_id, is_admin, is_active from organization_members order by user_id`;
  assert.deepEqual(rows.map((r) => ({ ...r })), [
    { user_id: ids.admin, is_admin: true, is_active: true },
    { user_id: ids.inativo, is_admin: false, is_active: false },
  ]);
});

test("toda linha existente das tabelas tenant pertence à Oxford", async () => {
  for (const table of tenantTables()) {
    const [{ outras }] = await sql.unsafe(
      `select count(*)::int as outras from "${table}" where organization_id is distinct from $1`,
      [OXFORD_ORG_ID],
    );
    assert.equal(outras, 0, table);
  }
  const [{ n }] = await sql`select count(*)::int as n from tasks where organization_id = ${OXFORD_ORG_ID}`;
  assert.equal(n, 1);
});

test("toda tabela tenant tem organization_id NOT NULL com FK para organizations; globais não têm", async () => {
  const cols = await sql<{ table_name: string; is_nullable: string }[]>`
    select table_name, is_nullable from information_schema.columns
    where table_schema = 'public' and column_name = 'organization_id'`;
  const fks = await sql<{ table_name: string }[]>`
    select tc.table_name from information_schema.table_constraints tc
    join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
    join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name
    where tc.constraint_type = 'FOREIGN KEY' and kcu.column_name = 'organization_id'
      and ccu.table_name = 'organizations'`;
  const withCol = new Map(cols.map((c) => [c.table_name, c.is_nullable]));
  const withFk = new Set(fks.map((f) => f.table_name));
  for (const t of tenantTables()) {
    assert.equal(withCol.get(t), "NO", `${t}: organization_id ausente ou anulável`);
    assert.ok(withFk.has(t), `${t}: sem FK para organizations`);
  }
  for (const g of GLOBAL_TABLES) {
    if (g === "organization_members") continue; // tem a coluna por definição
    assert.ok(!withCol.has(g), `${g} é global e não deveria ter organization_id`);
  }
});

test("depois da 2e: insert sem organization_id pega a org da transação; sem org marcada falha", async () => {
  // Falha fechada: sem app.org_id o default é NULL e o NOT NULL barra.
  await assert.rejects(sql`insert into clients (name) values ('Sem contexto')`, { code: "23502" });
  const [c] = await sql.begin(async (tx) => {
    await tx`select set_config('app.org_id', ${OXFORD_ORG_ID}, true)`;
    return tx`insert into clients (name) values ('Com contexto') returning organization_id`;
  });
  assert.equal(c.organization_id, OXFORD_ORG_ID);
});

test("logs imutáveis continuam imutáveis depois da migração", async () => {
  await assert.rejects(sql`update approval_log set decision = 'reprovado'`);
  await assert.rejects(sql`update agent_action_log set status = 'x'`);
});

test("o SQL de dados da 0025 é idempotente (rodar de novo não duplica nem altera)", async () => {
  const antes = await sql`select organization_id, user_id, is_admin, is_active from organization_members order by user_id`;
  const migracao = readFileSync(path.join(MIGRATIONS_DIR, "0025_org_oxford.sql"), "utf8");
  let executados = 0;
  for (const stmt of migracao.split("--> statement-breakpoint")) {
    if (/^\s*(--.*\n\s*)*insert/i.test(stmt)) {
      await sql.unsafe(stmt);
      executados++;
    }
  }
  assert.equal(executados, 2, "esperava os 2 INSERTs da 0025");
  const [{ n }] = await sql`select count(*)::int as n from organizations`;
  assert.equal(n, 1);
  const depois = await sql`select organization_id, user_id, is_admin, is_active from organization_members order by user_id`;
  assert.deepEqual(depois.map((r) => ({ ...r })), antes.map((r) => ({ ...r })));
});

test("o migrador não reaplica migrações já registradas", async () => {
  await migrateRemaining();
  const [{ n }] = await sql`select count(*)::int as n from organizations`;
  assert.equal(n, 1);
});
