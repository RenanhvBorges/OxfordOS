import "dotenv/config";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

/**
 * Aplica as migrações pendentes antes do `next build`. Assim o banco sempre
 * acompanha o código, sem passo manual.
 *
 * - Só migra no deploy de PRODUÇÃO da Vercel (VERCEL_ENV=production). Em
 *   preview/development pula: sem branch de banco por preview, o preview
 *   aponta para o banco de produção e migraria código ainda não aprovado.
 *   Quando a integração Neon criar um banco por preview, defina
 *   MIGRATE_ON_PREVIEW=true no ambiente Preview para migrar esse banco.
 * - Fora da Vercel (VERCEL_ENV ausente, ex.: build local) mantém o
 *   comportamento anterior.
 * - Sem DATABASE_URL (ex: build local sem banco): pula, sem erro.
 * - Usa a conexão direta (DATABASE_URL_UNPOOLED, da integração Neon) quando
 *   existe: DDL é mais seguro fora do pooler.
 * - Falha de migração derruba o build: melhor não publicar código novo
 *   contra um banco desatualizado (a versão anterior continua no ar).
 * - Migrações já aplicadas são ignoradas (tabela drizzle.__drizzle_migrations).
 */
/** Decide se este build deve migrar. Exportada para teste. */
export function shouldMigrate(env: Record<string, string | undefined>): { run: boolean; reason: string } {
  const vercelEnv = env.VERCEL_ENV;
  if (!vercelEnv) return { run: true, reason: "fora da Vercel" };
  if (vercelEnv === "production") return { run: true, reason: "deploy de produção" };
  if (env.MIGRATE_ON_PREVIEW === "true") return { run: true, reason: `${vercelEnv} com MIGRATE_ON_PREVIEW=true` };
  return { run: false, reason: `deploy de ${vercelEnv} (só produção migra)` };
}

async function main() {
  const decision = shouldMigrate(process.env);
  if (!decision.run) {
    console.log(`↷ Migrações: ${decision.reason} — pulando.`);
    return;
  }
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

// Só executa quando chamado como script (não ao ser importado pelos testes).
if (process.argv[1]?.includes("migrate-on-build")) {
  main().catch((err) => {
    console.error("❌ Falha ao aplicar migrações:", err);
    process.exit(1);
  });
}
