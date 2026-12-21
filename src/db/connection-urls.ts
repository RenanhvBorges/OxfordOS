/**
 * Qual conexão cada processo usa (Fase 2d). Módulo puro, testável sem banco.
 *
 * - App (Next.js): `APP_DATABASE_URL` quando existe — papel restrito
 *   `oxfordos_app`, sujeito ao RLS. Sem ela, `DATABASE_URL` (papel dono, como
 *   antes da 2d). Rollback da 2d = apagar `APP_DATABASE_URL`.
 * - Migrações: sempre o papel dono (`DATABASE_URL_UNPOOLED` ou `DATABASE_URL`).
 *   O papel do app não faz DDL; se alguém apontar a migração para ele, o
 *   build para com mensagem clara em vez de falhar no meio.
 *
 * Nunca devolve a URL em mensagem de erro (ela carrega a senha).
 */
export const APP_ROLE = "oxfordos_app";

type Env = Record<string, string | undefined>;

/** Conexão do app em tempo de execução. */
export function appDatabaseUrl(env: Env): string | undefined {
  // Vazia ou só espaços conta como ausente (a partida avisa: ver role-check).
  return env.APP_DATABASE_URL?.trim() || env.DATABASE_URL;
}

/** Papel (usuário) de uma URL de conexão, sem expor o resto. */
export function roleOfUrl(url: string): string | undefined {
  try {
    return decodeURIComponent(new URL(url).username) || undefined;
  } catch {
    return undefined;
  }
}

/** Conexão das migrações: papel dono; recusa o papel do app. */
export function migrationDatabaseUrl(env: Env): { url?: string; error?: string } {
  const url = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
  if (!url) return {};
  if (roleOfUrl(url) === APP_ROLE) {
    return {
      error:
        `a conexão das migrações usa o papel ${APP_ROLE}, que não pode alterar o schema. ` +
        "DATABASE_URL/DATABASE_URL_UNPOOLED devem continuar com o papel dono; o app usa APP_DATABASE_URL.",
    };
  }
  return { url };
}
