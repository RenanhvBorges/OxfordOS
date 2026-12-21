import { sql } from "drizzle-orm";
import { db } from "@/db";
import { log } from "@/lib/log";

/**
 * Conferência do papel do banco na partida do servidor (Fase 2d).
 *
 * O RLS só isola se o app conectar com um papel que NÃO seja superusuário,
 * NÃO tenha BYPASSRLS e NÃO seja dono das tabelas (o dono ignora o RLS sem
 * FORCE — doc do PostgreSQL, "Row Security Policies"). Se `APP_DATABASE_URL`
 * estiver definida mas apontar para um papel assim, o isolamento estaria
 * desligado sem ninguém notar: registra erro (vai ao Sentry). Nunca derruba o
 * app — a Oxford não pode parar — e não loga a URL nem a senha.
 */
export type DbRoleInfo = { role: string; superuser: boolean; bypassRls: boolean; ownsTables: boolean };

export async function inspectDbRole(): Promise<DbRoleInfo> {
  const rows = (await db.execute(sql`
    select current_user as role, r.rolsuper as superuser, r.rolbypassrls as bypass_rls,
      -- Dono direto OU membro do papel dono (herda a posse e também ignora o RLS).
      exists (select 1 from pg_catalog.pg_tables t
              where t.schemaname = 'public'
                and pg_catalog.pg_has_role(current_user, t.tableowner, 'USAGE')) as owns_tables
    from pg_catalog.pg_roles r where r.rolname = current_user`)) as unknown as {
    role: string;
    superuser: boolean;
    bypass_rls: boolean;
    owns_tables: boolean;
  }[];
  const r = rows[0];
  return { role: r.role, superuser: r.superuser, bypassRls: r.bypass_rls, ownsTables: r.owns_tables };
}

/** Motivos pelos quais o papel ignoraria o RLS (vazio = papel restrito). */
export function rlsBypassReasons(info: DbRoleInfo): string[] {
  const reasons: string[] = [];
  if (info.superuser) reasons.push("superusuário");
  if (info.bypassRls) reasons.push("BYPASSRLS");
  if (info.ownsTables) reasons.push("dono das tabelas");
  return reasons;
}

const CHECK_TIMEOUT_MS = 5000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("tempo esgotado")), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

export async function checkDbRoleAtStartup(env: Record<string, string | undefined> = process.env) {
  const value = env.APP_DATABASE_URL;
  // Sem APP_DATABASE_URL o app usa o papel dono de propósito (antes da 2d ou
  // depois de um rollback): nada a conferir.
  if (value === undefined) return;
  // Definida mas vazia: quase sempre engano ao configurar; o app cai no dono.
  if (value.trim() === "") {
    log.warn("APP_DATABASE_URL definida mas vazia: o app usa o papel dono e o RLS não isola");
    return;
  }
  try {
    const info = await withTimeout(inspectDbRole(), CHECK_TIMEOUT_MS);
    const reasons = rlsBypassReasons(info);
    if (reasons.length > 0) {
      log.error("Conexão do app ignora o RLS: APP_DATABASE_URL não usa o papel restrito", {
        role: info.role,
        reasons,
        err: new Error("db_role_ignora_rls"),
      });
    } else {
      log.info("App conectado com papel restrito (RLS ativo)", { role: info.role });
    }
  } catch (err) {
    log.warn("Não foi possível conferir o papel do banco na partida", { err });
  }
}
