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

/** Zera o banco de teste e aplica todas as migrações do zero. */
export async function resetAndMigrate(): Promise<void> {
  const sql = postgres(testDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(
      "DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;",
    );
    await migrate(drizzle(sql), { migrationsFolder: "src/db/migrations" });
  } finally {
    await sql.end();
  }
}

/** Conexão avulsa para asserções em SQL puro. */
export function rawSql() {
  return postgres(testDatabaseUrl(), { max: 1, onnotice: () => {} });
}
