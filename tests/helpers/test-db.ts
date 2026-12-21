/**
 * Banco de TESTE para os testes de integração.
 *
 * Proteção: só aceita TEST_DATABASE_URL apontando para host local (ou o
 * serviço "postgres" do CI) e banco cujo nome termina em "_test". Os testes
 * apagam o schema inteiro — nunca podem rodar contra Neon/produção.
 */
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

const SAFE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "postgres"]);

export function testDatabaseUrl(): string {
  const raw = process.env.TEST_DATABASE_URL;
  if (!raw) {
    throw new Error("TEST_DATABASE_URL não definida (ver README, seção Testes).");
  }
  const url = new URL(raw);
  const dbName = url.pathname.replace(/^\//, "");
  // Parâmetros na URL (ex.: ?host=...) podem redirecionar a conexão: recusa.
  if (!SAFE_HOSTS.has(url.hostname) || !/^[a-z0-9_]+_test$/i.test(dbName) || url.search) {
    throw new Error(
      "TEST_DATABASE_URL recusada: use um Postgres local com banco terminado em _test.",
    );
  }
  return raw;
}

// O cliente `db` do app lê DATABASE_URL no import: aponta para o banco de teste
// antes de qualquer import de "@/db". ESTE MÓDULO DEVE SER O PRIMEIRO IMPORT de
// todo teste de integração; senão "@/db" leria o DATABASE_URL real.
process.env.DATABASE_URL = testDatabaseUrl();

/**
 * Modo "papel do app" (Fase 2c/2d): com TEST_AS_APP_ROLE=true, o app (`@/db`)
 * conecta como `oxfordos_app` (via APP_DATABASE_URL) — sem BYPASSRLS e sem
 * ser dono das tabelas, como em produção a partir da 2d —, então toda
 * consulta passa pelo RLS.
 * Migrações e asserções em SQL puro (`rawSql`) continuam como superusuário.
 * Senha só de teste, definida em `resetAndMigrate` no banco local.
 */
const APP_ROLE_PASSWORD = "teste-local-papel-app";
export const asAppRole = process.env.TEST_AS_APP_ROLE === "true";

/** URL do banco de teste conectando como o papel do app (`oxfordos_app`). */
export function appRoleDatabaseUrl(): string {
  const url = new URL(testDatabaseUrl());
  url.username = "oxfordos_app";
  url.password = APP_ROLE_PASSWORD;
  return url.toString();
}

// Como em produção a partir da 2d: DATABASE_URL fica com o dono (migrações) e
// o app conecta por APP_DATABASE_URL. Fora do modo, garante que não vaze uma
// APP_DATABASE_URL do ambiente para o teste.
if (asAppRole) process.env.APP_DATABASE_URL = appRoleDatabaseUrl();
else delete process.env.APP_DATABASE_URL;
// Nos testes, operação sem organização ou withTenant aninhado é erro (em
// produção, durante a transição, só aviso).
process.env.TENANT_STRICT ??= "true";

/**
 * O papel do app nasce na migração 0028 sem login; só no banco local de teste
 * ele ganha login e senha (em produção, runbook da 2d).
 */
async function enableAppRoleLogin(sql: postgres.Sql): Promise<void> {
  // O papel é do cluster inteiro: suítes simultâneas em bancos diferentes do
  // mesmo Postgres podem alterá-lo ao mesmo tempo ("tuple concurrently
  // updated", XX000). O valor é sempre o mesmo, então basta repetir.
  for (let attempt = 1; ; attempt++) {
    try {
      await sql.unsafe(`ALTER ROLE oxfordos_app LOGIN PASSWORD '${APP_ROLE_PASSWORD}'`);
      return;
    } catch (err) {
      if ((err as { code?: string }).code !== "XX000" || attempt >= 10) throw err;
      await new Promise((r) => setTimeout(r, 50 * attempt));
    }
  }
}

/** Zera o banco de teste e aplica todas as migrações do zero. */
export async function resetAndMigrate(): Promise<void> {
  const sql = postgres(testDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(
      "DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;",
    );
    await migrate(drizzle(sql), { migrationsFolder: "src/db/migrations" });
    await enableAppRoleLogin(sql);
  } finally {
    await sql.end();
  }
}

/** Conexão avulsa para asserções em SQL puro. */
export function rawSql() {
  return postgres(testDatabaseUrl(), { max: 1, onnotice: () => {} });
}

/**
 * Zera o banco e aplica só as `count` primeiras migrações do journal — para
 * simular o banco de produção antes de uma mudança e testar o backfill.
 */
export async function resetAndMigrateFirst(count: number): Promise<void> {
  const { mkdtempSync, cpSync, readFileSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "oxfordos-migr-"));
  cpSync("src/db/migrations", dir, { recursive: true });
  const journalPath = join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));
  journal.entries = journal.entries.slice(0, count);
  writeFileSync(journalPath, JSON.stringify(journal));

  const sql = postgres(testDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(
      "DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;",
    );
    await migrate(drizzle(sql), { migrationsFolder: dir });
  } finally {
    await sql.end();
  }
}

/** Aplica as migrações que faltam (como o deploy faz). */
export async function migrateRemaining(): Promise<void> {
  const sql = postgres(testDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), { migrationsFolder: "src/db/migrations" });
    await enableAppRoleLogin(sql);
  } finally {
    await sql.end();
  }
}
