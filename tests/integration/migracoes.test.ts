import { rawSql, resetAndMigrate } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { is } from "drizzle-orm";
import * as schema from "@/db/schema";

const sql = rawSql();

before(async () => {
  await resetAndMigrate();
});

after(async () => {
  await sql.end();
});

test("todas as migrações aplicam num banco vazio", async () => {
  const [{ count }] = await sql`select count(*)::int as count from drizzle.__drizzle_migrations`;
  assert.ok(count > 0);
});

test("toda tabela do schema.ts existe no banco migrado (e vice-versa)", async () => {
  const expected = (Object.values(schema) as unknown[])
    .filter((v): v is PgTable => is(v, PgTable))
    .map((t) => getTableConfig(t).name)
    .sort();
  const rows = await sql<{ table_name: string }[]>`
    select table_name from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE'`;
  const actual = rows.map((r) => r.table_name).sort();
  assert.deepEqual(actual, expected);
});

test("approval_log é imutável (UPDATE e DELETE bloqueados pelo banco)", async () => {
  // Desde a 2e, sem organização na transação o insert precisa dizer a org.
  const org = schema.OXFORD_ORG_ID;
  const [client] = await sql`insert into clients (organization_id, name) values (${org}, 'Cliente') returning id`;
  const [deliv] = await sql`
    insert into deliverables (organization_id, client_id, title) values (${org}, ${client.id}, 'Peça') returning id`;
  const [log] = await sql`
    insert into approval_log (organization_id, deliverable_id, decision)
    values (${org}, ${deliv.id}, 'aprovado') returning id`;
  await assert.rejects(sql`update approval_log set decision = 'reprovado' where id = ${log.id}`);
  await assert.rejects(sql`delete from approval_log where id = ${log.id}`);
});

test("agent_action_log é imutável (UPDATE, DELETE e TRUNCATE bloqueados)", async () => {
  const id = "00000000-0000-0000-0000-0000000000aa";
  const [row] = await sql`
    insert into agent_action_log
      (organization_id, agent_id, agent_name, origin, owner_user_id, client_id, client_name, platform,
       account_id, object_type, object_id, action, status)
    values (${schema.OXFORD_ORG_ID}, ${id}, 'Agente', 'chat', ${id}, ${id}, 'Cliente', 'meta', 'act_1',
            'campaign', 'c1', 'pausar', 'ok')
    returning id`;
  await assert.rejects(sql`update agent_action_log set status = 'x' where id = ${row.id}`);
  await assert.rejects(sql`delete from agent_action_log where id = ${row.id}`);
  await assert.rejects(sql`truncate agent_action_log`);
});
