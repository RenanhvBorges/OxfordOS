import { test } from "node:test";
import assert from "node:assert/strict";
import { appDatabaseUrl, migrationDatabaseUrl, roleOfUrl } from "@/db/connection-urls";

const DONO = "postgres://neondb_owner:segredo@host-pooler/db";
const DONO_DIRETO = "postgres://neondb_owner:segredo@host/db";
const APP = "postgres://oxfordos_app:outro@host-pooler/db";

test("app usa APP_DATABASE_URL quando existe; senão DATABASE_URL (rollback = apagar a variável)", () => {
  assert.equal(appDatabaseUrl({ DATABASE_URL: DONO, APP_DATABASE_URL: APP }), APP);
  assert.equal(appDatabaseUrl({ DATABASE_URL: DONO }), DONO);
  assert.equal(appDatabaseUrl({ DATABASE_URL: DONO, APP_DATABASE_URL: "" }), DONO);
  assert.equal(appDatabaseUrl({ DATABASE_URL: DONO, APP_DATABASE_URL: "  " }), DONO);
  assert.equal(appDatabaseUrl({}), undefined);
});

test("migração usa o papel dono (direta antes da pooled) e ignora APP_DATABASE_URL", () => {
  assert.deepEqual(
    migrationDatabaseUrl({ DATABASE_URL: DONO, DATABASE_URL_UNPOOLED: DONO_DIRETO, APP_DATABASE_URL: APP }),
    { url: DONO_DIRETO },
  );
  assert.deepEqual(migrationDatabaseUrl({ DATABASE_URL: DONO }), { url: DONO });
  assert.deepEqual(migrationDatabaseUrl({}), {});
});

test("migração apontada para o papel do app é recusada, sem expor a URL", () => {
  const r = migrationDatabaseUrl({ DATABASE_URL: APP });
  assert.equal(r.url, undefined);
  assert.match(r.error ?? "", /oxfordos_app/);
  assert.doesNotMatch(r.error ?? "", /outro|host/);
  assert.ok(migrationDatabaseUrl({ DATABASE_URL: DONO, DATABASE_URL_UNPOOLED: APP }).error);
});

test("papel da URL", () => {
  assert.equal(roleOfUrl(APP), "oxfordos_app");
  assert.equal(roleOfUrl("não é url"), undefined);
});
