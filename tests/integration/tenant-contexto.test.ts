import { resetAndMigrate, rawSql } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/db";
import { OXFORD_ORG_ID } from "@/db/schema";
import { withTenant } from "@/lib/db/tenant";
import { currentOrgId, runAsOrg, tenantDb } from "@/lib/tenant-context";
import { listActiveUsers, listCollaborators } from "@/lib/queries";
import { materializeRecurrences } from "@/lib/recurrence";

const raw = rawSql();
const ORG_B = "00000000-0000-0000-0000-0000000000b2";
const ids = {
  oxford: "10000000-0000-0000-0000-0000000000a1",
  deB: "10000000-0000-0000-0000-0000000000b1",
};

before(async () => {
  await resetAndMigrate();
  await raw`insert into organizations (id, name, slug) values (${ORG_B}, 'Agência B', 'agencia-b')`;
  await raw`insert into users (id, name, email) values (${ids.oxford}, 'Da Oxford', 'ox@example.test'), (${ids.deB}, 'Da B', 'b@example.test')`;
  await raw`insert into organization_members (organization_id, user_id) values (${OXFORD_ORG_ID}, ${ids.oxford}), (${ORG_B}, ${ids.deB})`;
});

after(async () => {
  await raw.end();
  await (db.$client as { end: () => Promise<void> }).end();
});

test("sem organização no contexto: erro no modo estrito (falha fechada)", async () => {
  await assert.rejects(currentOrgId(), /sem organização/i);
  await assert.rejects(tenantDb(async () => 1), /sem organização/i);
});

test("runAsOrg define a organização da operação", async () => {
  assert.equal(await runAsOrg(ORG_B, () => currentOrgId()), ORG_B);
});

test("withTenant aninhado é erro no modo estrito", async () => {
  await assert.rejects(
    withTenant(OXFORD_ORG_ID, () => withTenant(OXFORD_ORG_ID, async () => 1)),
    /aninhado/,
  );
});

test("listas de pessoas só mostram membros da organização atual", async () => {
  const daOxford = await runAsOrg(OXFORD_ORG_ID, () => listCollaborators());
  assert.deepEqual(daOxford.map((u) => u.id), [ids.oxford]);
  const daB = await runAsOrg(ORG_B, () => listActiveUsers());
  assert.deepEqual(daB.map((u) => u.id), [ids.deB]);
});

test("recorrência gera a ocorrência na organização do modelo", async () => {
  const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000);
  await raw`insert into tasks (organization_id, title, area, recurrence, due_date, created_by)
            values (${ORG_B}, 'Relatório B', 'trafego', 'diaria', ${ontem}, ${ids.deB})`;
  const r = await materializeRecurrences();
  assert.ok(r.created >= 1);
  const rows = await raw`select distinct t.organization_id as t, a.organization_id as a
    from tasks t join task_activity a on a.task_id = t.id where t.recurrence_parent_id is not null`;
  assert.deepEqual(rows.map((x) => ({ ...x })), [{ t: ORG_B, a: ORG_B }]);
});
