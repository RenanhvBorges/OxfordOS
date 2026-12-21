import { cache } from "react";
import { headers } from "next/headers";
import { auth } from "./auth";
import { systemDb } from "./db/system";
import { withTenant } from "./db/tenant";
import {
  users,
  userRoles,
  rolePermissions,
  roles,
  permissions,
} from "@/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { resolveMembership } from "./org-members";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  isActive: boolean;
  /** Organização (agência) do usuário (filiação em organization_members). */
  organizationId: string;
  roleKeys: string[];
  /** União das permissões de todos os cargos (seção 7 do PRD). */
  permissions: Set<string>;
}

/**
 * Carrega o usuário autenticado e suas permissões efetivas.
 * `cache` garante uma única resolução por request no Server Component tree.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;
  return loadUserById(session.user.id);
});

/**
 * Carrega um usuário e suas permissões efetivas pelo id, sem depender de
 * sessão. Usado por processos em segundo plano (ex: agendamentos dos agentes)
 * que precisam aplicar o escopo de um usuário. Mesma regra do getCurrentUser.
 */
export async function loadUserById(userId: string): Promise<CurrentUser | null> {
  // Busca o registro do usuário no banco. Os campos customizados (is_admin,
  // is_active) não vêm no session.user do Better Auth, e ler do banco também
  // garante que uma desativação recente tenha efeito imediato.
  // `users` é global (Better Auth): leitura de sistema.
  const [u] = await systemDb
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!u) return null;

  const organizationId = await resolveMembership(u);

  // Cargos e permissões são da organização do usuário: filtro explícito
  // (além do RLS da 2c), para um vínculo de outra organização nunca contar.
  const { roleRows, permKeys } = await withTenant(organizationId, async (tx) => {
    const roleRows = await tx
      .select({ id: roles.id, key: roles.key })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(
        and(
          eq(userRoles.userId, u.id),
          eq(userRoles.organizationId, organizationId),
          eq(roles.organizationId, organizationId),
          eq(roles.isActive, true),
        ),
      );

    const roleIds = roleRows.map((r) => r.id);

    // Permissões efetivas = união das permissões de todos os cargos.
    let permKeys: string[] = [];
    if (roleIds.length > 0) {
      const permRows = await tx
        .select({ key: permissions.key })
        .from(rolePermissions)
        .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
        .where(
          and(
            inArray(rolePermissions.roleId, roleIds),
            eq(rolePermissions.organizationId, organizationId),
          ),
        );
      permKeys = permRows.map((p) => p.key);
    }
    return { roleRows, permKeys };
  });

  return {
    id: u.id,
    name: u.name,
    email: u.email,
    isAdmin: u.isAdmin,
    isActive: u.isActive,
    organizationId,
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
