import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { db } from "@/db";
import {
  users,
  userRoles,
  rolePermissions,
  roles,
  permissions,
} from "@/db/schema";
import { and, eq, inArray } from "drizzle-orm";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  isActive: boolean;
  roleKeys: string[];
  /** União das permissões de todos os cargos (seção 7 do PRD). */
  permissions: Set<string>;
}

/**
 * Carrega o usuário autenticado e suas permissões efetivas.
 * `cache` garante uma única resolução por request no Server Component tree.
 *
 * Colaborador desativado vale como sem sessão: desativar não encerra a sessão
 * no Better Auth, então o corte acontece aqui, por onde passam todas as
 * páginas, ações e rotas do Modo Interno.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;
  const user = await loadUserById(session.user.id);
  return user?.isActive ? user : null;
});

/**
 * Carrega um usuário e suas permissões efetivas pelo id, sem depender de
 * sessão. Usado por processos em segundo plano (ex: agendamentos dos agentes)
 * que precisam aplicar o escopo de um usuário. Não filtra desativados: quem
 * chama confere `isActive`.
 */
export async function loadUserById(userId: string): Promise<CurrentUser | null> {
  // Busca o registro do usuário no banco. Os campos customizados (is_admin,
  // is_active) não vêm no session.user do Better Auth, e ler do banco também
  // garante que uma desativação recente tenha efeito imediato.
  const [u] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!u) return null;

  // Cargos do usuário
  const roleRows = await db
    .select({ id: roles.id, key: roles.key })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(and(eq(userRoles.userId, u.id), eq(roles.isActive, true)));

  const roleIds = roleRows.map((r) => r.id);

  // Permissões efetivas = união das permissões de todos os cargos.
  let permKeys: string[] = [];
  if (roleIds.length > 0) {
    const permRows = await db
      .select({ key: permissions.key })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(inArray(rolePermissions.roleId, roleIds));
    permKeys = permRows.map((p) => p.key);
  }

  return {
    id: u.id,
    name: u.name,
    email: u.email,
    isAdmin: u.isAdmin,
    isActive: u.isActive,
    roleKeys: roleRows.map((r) => r.key),
    permissions: new Set(permKeys),
  };
}

/** Admin tem acesso total; caso contrário, checa a permissão específica. */
export function can(user: CurrentUser | null, permission: string): boolean {
  if (!user || !user.isActive) return false;
  if (user.isAdmin) return true;
  return user.permissions.has(permission);
}

/** Garante um usuário autenticado; lança se não houver. Uso em server actions. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user || !user.isActive) {
    throw new Error("Não autenticado.");
  }
  return user;
}

/** Garante que o usuário é admin. Uso em server actions administrativas. */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.isAdmin) {
    throw new Error("Acesso restrito a administradores.");
  }
  return user;
}

/**
 * Garante que o usuário é admin. Uso em páginas de /admin, antes de buscar
 * qualquer dado. O layout não basta: o Next não o reexecuta a cada navegação
 * (docs: guides/authentication, "Layouts and auth checks").
 */
export async function requireAdminPage(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user || !user.isActive) redirect("/login");
  if (!user.isAdmin) redirect("/");
  return user;
}

/** Garante uma permissão específica (admin sempre passa). */
export async function requirePermission(
  permission: string,
): Promise<CurrentUser> {
  const user = await requireUser();
  if (!can(user, permission)) {
    throw new Error("Permissão insuficiente.");
  }
  return user;
}
