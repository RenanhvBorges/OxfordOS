import "dotenv/config";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

/**
 * Aplica as migrações pendentes antes do `next build` (roda em todo deploy
 * da Vercel). Assim o banco sempre acompanha o código, sem passo manual.
 *
 * - Sem DATABASE_URL (ex: build local sem banco): pula, sem erro.
 * - Usa a conexão direta (DATABASE_URL_UNPOOLED, da integração Neon) quando
 *   existe: DDL é mais seguro fora do pooler.
 * - Falha de migração derruba o build: melhor não publicar código novo
 *   contra um banco desatualizado (a versão anterior continua no ar).
 * - Migrações já aplicadas são ignoradas (tabela drizzle.__drizzle_migrations).
 */
async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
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
