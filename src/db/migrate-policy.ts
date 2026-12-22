/**
 * Decide se o build deve aplicar migrações. Módulo puro (sem efeitos
 * colaterais nem dotenv) para poder ser testado sem tocar em banco.
 *
 * - Produção da Vercel (VERCEL_ENV=production): migra.
 * - Preview/development: NÃO migra — sem banco próprio, o preview aponta para
 *   o banco de produção. Com MIGRATE_ON_PREVIEW=true (integração Neon criando
 *   um banco por preview), migra esse banco.
 * - Na Vercel sem VERCEL_ENV (variáveis de sistema não expostas): NÃO migra
 *   — sem saber o ambiente, falha fechado.
 * - Fora da Vercel (ex.: build local): migra, como antes.
 */
export function shouldMigrate(env: Record<string, string | undefined>): { run: boolean; reason: string } {
  const vercelEnv = env.VERCEL_ENV;
  if (!vercelEnv) {
    if (env.VERCEL) return { run: false, reason: "Vercel sem VERCEL_ENV (ambiente desconhecido)" };
    return { run: true, reason: "fora da Vercel" };
  }
  if (vercelEnv === "production") return { run: true, reason: "deploy de produção" };
  if (env.MIGRATE_ON_PREVIEW === "true") return { run: true, reason: `${vercelEnv} com MIGRATE_ON_PREVIEW=true` };
  return { run: false, reason: `deploy de ${vercelEnv} (só produção migra)` };
}
