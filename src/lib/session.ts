import { cache } from "react";
import { headers } from "next/headers";
import { auth } from "./auth";
import { withTenant } from "./db/tenant";
import {
  userRoles,
  rolePermissions,
  roles,
  permissions,
} from "@/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { findMember, type Member } from "./org-members";
import { log } from "./log";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  /** Admin e ativo NA organização abaixo (filiação em organization_members). */
  isAdmin: boolean;
  isActive: boolean;
  /** Organização (agência) do usuário. */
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
 *
 * Rotina de uma organização passa `organizationId`: valem o admin, o ativo e
 * os cargos do usuário NAQUELA organização (null se ele não for membro dela).
 */
export async function loadUserById(
  userId: string,
  organizationId?: string,
): Promise<CurrentUser | null> {
  // Admin e ativo não vêm no session.user do Better Auth; ler do banco também
  // garante que uma desativação recente tenha efeito imediato.
  const member = await findMember(userId, organizationId);
  if (!member) {
    log.warn("usuário sem filiação na organização: sem acesso", { userId });
    return null;
  }
  return withPermissions(member);
}

async function withPermissions(member: Member): Promise<CurrentUser> {
  const { organizationId } = member;

  // Cargos e permissões são da organização do usuário: filtro explícito
  // (além do RLS da 2c), para um vínculo de outra organização nunca contar.
  const { roleRows, permKeys } = await withTenant(organizationId, async (tx) => {
    const roleRows = await tx
      .select({ id: roles.id, key: roles.key })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(
        and(
          eq(userRoles.userId, member.id),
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
    ...member,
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
