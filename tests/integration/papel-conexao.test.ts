/**
 * Fase 2d — conferência do papel do banco na partida (lib/db/role-check.ts).
 * Roda nos dois modos da suíte: como dono (padrão) o papel ignora o RLS; como
 * papel do app (TEST_AS_APP_ROLE=true) é restrito.
 */
import { resetAndMigrate, asAppRole } from "../helpers/test-db";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/db";
import { inspectDbRole, rlsBypassReasons } from "@/lib/db/role-check";

before(async () => {
  await resetAndMigrate();
});

after(async () => {
  await (db.$client as { end: () => Promise<void> }).end();
});

test("o papel da conexão do app é identificado e classificado", async () => {
  const info = await inspectDbRole();
  if (asAppRole) {
    assert.equal(info.role, "oxfordos_app");
    assert.deepEqual(rlsBypassReasons(info), []);
  } else {
    // Dono/superusuário (antes da 2d ou após rollback): ignoraria o RLS.
    assert.ok(rlsBypassReasons(info).length > 0);
  }
});

test("motivos: superusuário, BYPASSRLS e dono das tabelas", () => {
  const base = { role: "x", superuser: false, bypassRls: false, ownsTables: false };
  assert.deepEqual(rlsBypassReasons(base), []);
  assert.deepEqual(rlsBypassReasons({ ...base, ownsTables: true }), ["dono das tabelas"]);
  assert.deepEqual(rlsBypassReasons({ ...base, superuser: true, bypassRls: true }), ["superusuário", "BYPASSRLS"]);
});
