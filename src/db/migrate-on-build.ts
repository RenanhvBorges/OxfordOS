import "dotenv/config";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { shouldMigrate } from "./migrate-policy";
import { migrationDatabaseUrl } from "./connection-urls";

/**
 * Aplica as migrações pendentes antes do `next build`. Assim o banco sempre
 * acompanha o código, sem passo manual.
 *
 * - Só migra no deploy de PRODUÇÃO da Vercel; preview só com
 *   MIGRATE_ON_PREVIEW=true. Regra em ./migrate-policy.ts.
 * - Sem DATABASE_URL (ex: build local sem banco): pula, sem erro.
 * - Usa a conexão direta (DATABASE_URL_UNPOOLED, da integração Neon) quando
 *   existe: DDL é mais seguro fora do pooler.
 * - Sempre com o papel dono, nunca APP_DATABASE_URL (Fase 2d): o papel do app
 *   não altera o schema. Se a conexão apontar para ele, o build para.
 * - Falha de migração derruba o build: melhor não publicar código novo
 *   contra um banco desatualizado (a versão anterior continua no ar).
 * - Migrações já aplicadas são ignoradas (tabela drizzle.__drizzle_migrations).
 */
async function main() {
  const decision = shouldMigrate(process.env);
  if (!decision.run) {
    console.log(`↷ Migrações: ${decision.reason} — pulando.`);
    return;
  }
  const { url, error } = migrationDatabaseUrl(process.env);
  if (error) throw new Error(error);
  if (!url) {
    console.log("↷ Migrações: DATABASE_URL ausente — pulando.");
    return;
  }
  const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder: "src/db/migrations" });
    console.log("✓ Migrações aplicadas (banco em dia).");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("❌ Falha ao aplicar migrações:", err);
  process.exit(1);
});
