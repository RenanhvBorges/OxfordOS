import "server-only";
import { db } from "@/db";
import {
  users,
  roles,
  userRoles,
  permissions,
  rolePermissions,
  invitations,
  clients,
  clientMembers,
} from "@/db/schema";
import { and, eq, desc, isNull, asc, inArray } from "drizzle-orm";

// Consultas compartilhadas do Modo Interno (server-side).

export async function listCollaborators() {
  const rows = await db
    .select()
    .from(users)
    .orderBy(desc(users.createdAt));

  // Cargos de cada usuário (agregados em memória — volume pequeno no MVP).
  const allUserRoles = await db
    .select({
      userId: userRoles.userId,
      roleKey: roles.key,
      roleName: roles.name,
    })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(roles.isActive, true));

  const rolesByUser = new Map<string, { key: string; name: string }[]>();
  for (const r of allUserRoles) {
    const arr = rolesByUser.get(r.userId) ?? [];
    arr.push({ key: r.roleKey, name: r.roleName });
    rolesByUser.set(r.userId, arr);
  }

  return rows.map((u) => ({
    ...u,
    roles: rolesByUser.get(u.id) ?? [],
  }));
}

export async function listPendingInvitations() {
  return db
    .select()
    .from(invitations)
    .where(isNull(invitations.acceptedAt))
    .orderBy(desc(invitations.createdAt));
}

/** Cargos habilitados (os de outros setores ficam fora das telas de Admin). */
export async function listRoles() {
  return db
    .select()
    .from(roles)
    .where(eq(roles.isActive, true))
    .orderBy(asc(roles.name));
}

/** Descarta ids de cargos desativados/inexistentes (entrada vinda do cliente). */
export async function onlyActiveRoleIds(roleIds: string[]): Promise<string[]> {
  if (roleIds.length === 0) return [];
  const rows = await db
    .select({ id: roles.id })
    .from(roles)
    .where(and(inArray(roles.id, roleIds), eq(roles.isActive, true)));
  return rows.map((r) => r.id);
}

export async function listPermissions() {
  return db.select().from(permissions).orderBy(asc(permissions.key));
}

export async function listClients() {
  const rows = await db
    .select({
      id: clients.id,
      name: clients.name,
      company: clients.company,
      contactName: clients.contactName,
      contactEmail: clients.contactEmail,
      contactPhone: clients.contactPhone,
      isActive: clients.isActive,
      pmId: clients.pmId,
      pmName: users.name,
    })
    .from(clients)
    .leftJoin(users, eq(clients.pmId, users.id))
    .orderBy(asc(clients.name));
  return rows;
}

/** Colaboradores ativos elegíveis a PM responsável de um cliente. */
export async function listActiveUsers() {
  return db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(eq(users.isActive, true))
    .orderBy(asc(users.name));
}

export async function getRoleWithPermissions(roleId: string) {
  const [role] = await db
    .select()
    .from(roles)
    .where(eq(roles.id, roleId))
    .limit(1);
  if (!role) return null;

  const perms = await db
    .select({ permissionId: rolePermissions.permissionId })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, roleId));

  return { role, permissionIds: new Set(perms.map((p) => p.permissionId)) };
}

/** Equipe de tráfego elencada em um cliente. */
export async function listClientMembers(clientId: string) {
  return db
    .select({ id: users.id, name: users.name })
    .from(clientMembers)
    .innerJoin(users, eq(clientMembers.userId, users.id))
    .where(eq(clientMembers.clientId, clientId))
    .orderBy(asc(users.name));
}

/** Gestores de Tráfego ativos (candidatos à equipe de um cliente). */
export async function listTrafficManagers() {
  return db
    .selectDistinct({ id: users.id, name: users.name })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(and(eq(users.isActive, true), eq(roles.key, "gestor_trafego")))
    .orderBy(asc(users.name));
}
