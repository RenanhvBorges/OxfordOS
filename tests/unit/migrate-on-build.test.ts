import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldMigrate } from "@/db/migrate-policy";

test("produção migra", () => {
  assert.equal(shouldMigrate({ VERCEL_ENV: "production" }).run, true);
});

test("preview e development NÃO migram (protege o banco de produção)", () => {
  assert.equal(shouldMigrate({ VERCEL_ENV: "preview" }).run, false);
  assert.equal(shouldMigrate({ VERCEL_ENV: "development" }).run, false);
});

test("preview migra só com MIGRATE_ON_PREVIEW=true (banco próprio do preview)", () => {
  assert.equal(shouldMigrate({ VERCEL_ENV: "preview", MIGRATE_ON_PREVIEW: "true" }).run, true);
  assert.equal(shouldMigrate({ VERCEL_ENV: "preview", MIGRATE_ON_PREVIEW: "1" }).run, false);
});

test("fora da Vercel mantém o comportamento anterior", () => {
  assert.equal(shouldMigrate({}).run, true);
});

test("na Vercel sem VERCEL_ENV não migra (falha fechado)", () => {
  assert.equal(shouldMigrate({ VERCEL: "1" }).run, false);
});
