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
 * - Na Vercel, só migra deploys de PRODUÇÃO. Deploys de Preview (qualquer
 *   branch/PR) não tocam no banco, a menos que PREVIEW_DATABASE_ISOLATED=true
 *   — use isso apenas quando o Preview tiver banco próprio (ex: branch do
 *   Neon por preview). Assim, código ainda não aprovado nunca altera o banco
 *   de produção de uma agência.
 */
function shouldMigrate(): { ok: boolean; reason: string } {
  const env = process.env.VERCEL_ENV; // production | preview | development | undefined
  if (!env) return { ok: true, reason: "fora da Vercel" };
  if (env === "production") return { ok: true, reason: "deploy de produção" };
  if (env === "preview" && process.env.PREVIEW_DATABASE_ISOLATED === "true") {
    return { ok: true, reason: "preview com banco isolado" };
  }
  return {
    ok: false,
    reason: `deploy "${env}" sem banco isolado (defina PREVIEW_DATABASE_ISOLATED=true se o Preview tiver banco próprio)`,
  };
}

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) {
    console.log("↷ Migrações: DATABASE_URL ausente — pulando.");
    return;
  }
  const decision = shouldMigrate();
  if (!decision.ok) {
    console.log(`↷ Migrações puladas: ${decision.reason}.`);
    return;
  }
  console.log(`→ Migrações: ${decision.reason}.`);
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
