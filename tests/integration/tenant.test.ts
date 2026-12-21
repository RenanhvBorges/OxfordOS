import { resetAndMigrate, rawSql } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { sql as dsql } from "drizzle-orm";
import { db } from "@/db";
import { OXFORD_ORG_ID, organizations } from "@/db/schema";
import { withTenant } from "@/lib/db/tenant";
import { createCredentialUser } from "@/lib/users";

const raw = rawSql();
const OUTRA_ORG = "00000000-0000-0000-0000-0000000000b2";

before(async () => {
  await resetAndMigrate();
});

after(async () => {
  await raw.end();
  await (db.$client as { end: () => Promise<void> }).end();
});

const orgAtual = async (exec: { execute: typeof db.execute }) => {
  const rows = await exec.execute<{ v: string | null }>(dsql`select current_setting('app.org_id', true) as v`);
  return rows[0].v;
};

test("withTenant marca app.org_id só dentro da transação", async () => {
  const dentro = await withTenant(OXFORD_ORG_ID, (tx) => orgAtual(tx));
  assert.equal(dentro, OXFORD_ORG_ID);
  // Fora da transação o valor não vaza (testa várias conexões do pool).
  for (let i = 0; i < 20; i++) {
    const fora = await orgAtual(db);
    assert.ok(fora === null || fora === "", `vazou app.org_id: ${fora}`);
  }
});

test("withTenant desfaz tudo se a função falhar", async () => {
  await assert.rejects(
    withTenant(OXFORD_ORG_ID, async (tx) => {
      await tx.insert(organizations).values({ id: OUTRA_ORG, name: "B", slug: "b-rollback" });
      throw new Error("falhou");
    }),
  );
  const [{ n }] = await raw`select count(*)::int as n from organizations where slug = 'b-rollback'`;
  assert.equal(n, 0);
});

test("withTenant recusa organização inválida (sem tocar no banco)", async () => {
  await assert.rejects(withTenant("x' or 1=1 --", async () => 1), /organização inválida/);
});

test("usuário criado já nasce membro da Oxford", async () => {
  const r = await createCredentialUser({ name: "Nova", email: "nova@example.test", password: "senha-forte-123" });
  assert.ok(r.ok);
  const rows = await raw`select organization_id, is_admin, is_active from organization_members where user_id = ${r.userId}`;
  assert.deepEqual(rows.map((x) => ({ ...x })), [{ organization_id: OXFORD_ORG_ID, is_admin: false, is_active: true }]);
});

test("cargo: chave repetida na mesma organização é barrada", async () => {
  await raw`insert into roles (organization_id, key, name, sector) values (${OXFORD_ORG_ID}, 'pm-x', 'PM', 'operacoes')`;
  await assert.rejects(
    raw`insert into roles (organization_id, key, name, sector) values (${OXFORD_ORG_ID}, 'pm-x', 'PM2', 'operacoes')`,
    { code: "23505" },
  );
});
