import "server-only";
import { tenantDb } from "./tenant-context";
import { withTenant, type TenantTx } from "./db/tenant";
import {
  users,
  roles,
  userRoles,
  permissions,
  rolePermissions,
  invitations,
  clients,
  clientMembers,
  organizationMembers,
} from "@/db/schema";
import { and, eq, desc, isNull, asc, inArray, sql, type SQL } from "drizzle-orm";

// Consultas compartilhadas do Modo Interno (server-side).
//
// `users` é global (uma pessoa pode, no futuro, estar em mais de uma agência):
// toda lista de pessoas passa por `organization_members` da organização atual.
// O RLS não filtra `users`, então este filtro é a proteção.

/** Filiação de `users.id` na organização da transação (app.org_id), com condição extra. */
const membershipInCurrentOrg = (extra: SQL) => sql`exists (select 1 from ${organizationMembers} om
  where om.user_id = ${users.id}
    and om.organization_id = nullif(current_setting('app.org_id', true), '')::uuid${extra})`;

/** Condição: usuário é membro da organização da transação, ativo ou não. */
export const isMemberOfCurrentOrg = membershipInCurrentOrg(sql``);
/** Condição: membro ATIVO da organização da transação. */
export const isActiveMemberOfCurrentOrg = membershipInCurrentOrg(sql` and om.is_active`);
/** Condição: administrador ativo da organização da transação. */
export const isActiveAdminOfCurrentOrg = membershipInCurrentOrg(sql` and om.is_active and om.is_admin`);

export async function listCollaborators() {
  const [rows, allUserRoles] = await tenantDb((tx, orgId) => Promise.all([
    // Admin e ativo são da filiação nesta organização.
    tx
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        isAdmin: organizationMembers.isAdmin,
        isActive: organizationMembers.isActive,
      })
      .from(users)
      .innerJoin(organizationMembers, eq(organizationMembers.userId, users.id))
      .where(eq(organizationMembers.organizationId, orgId))
      .orderBy(desc(users.createdAt)),
    // Cargos de cada usuário (agregados em memória — volume pequeno no MVP).
    tx
    .select({
      userId: userRoles.userId,
      roleKey: roles.key,
      roleName: roles.name,
    })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(
      and(
        eq(userRoles.organizationId, orgId),
        eq(roles.organizationId, orgId),
        eq(roles.isActive, true),
      ),
    ),
  ]));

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
  return tenantDb((tx, orgId) =>
    tx
      .select()
      .from(invitations)
      .where(and(eq(invitations.organizationId, orgId), isNull(invitations.acceptedAt)))
      .orderBy(desc(invitations.createdAt)),
  );
}

/** Cargos habilitados (os de outros setores ficam fora das telas de Admin). */
export async function listRoles() {
  return tenantDb((tx, orgId) =>
    tx
      .select()
      .from(roles)
      .where(and(eq(roles.organizationId, orgId), eq(roles.isActive, true)))
      .orderBy(asc(roles.name)),
  );
}

/** Descarta ids de cargos desativados/inexistentes (entrada vinda do cliente). */
export async function onlyActiveRoleIds(roleIds: string[]): Promise<string[]> {
  if (roleIds.length === 0) return [];
  const rows = await tenantDb((tx, orgId) =>
    tx
      .select({ id: roles.id })
      .from(roles)
      .where(
        and(eq(roles.organizationId, orgId), inArray(roles.id, roleIds), eq(roles.isActive, true)),
      ),
  );
  return rows.map((r) => r.id);
}

export async function listPermissions() {
  // Catálogo global (igual para todas as organizações).
  return tenantDb((tx) => tx.select().from(permissions).orderBy(asc(permissions.key)));
}

/**
 * Clientes da organização. Com `organizationId` (ex.: do usuário já
 * carregado), não depende do contexto da requisição.
 */
export async function listClients(organizationId?: string) {
  const query = (tx: TenantTx, orgId: string) => tx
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
    .where(eq(clients.organizationId, orgId))
    .orderBy(asc(clients.name));
  return organizationId
    ? withTenant(organizationId, (tx) => query(tx, organizationId))
    : tenantDb(query);
}

/** Colaboradores ativos elegíveis a PM responsável de um cliente. */
export async function listActiveUsers() {
  return tenantDb((tx) =>
    tx
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(isActiveMemberOfCurrentOrg)
      .orderBy(asc(users.name)),
  );
}

export async function getRoleWithPermissions(roleId: string) {
  return tenantDb(async (tx, orgId) => {
    const [role] = await tx
      .select()
      .from(roles)
      .where(and(eq(roles.id, roleId), eq(roles.organizationId, orgId)))
      .limit(1);
    if (!role) return null;

    const perms = await tx
      .select({ permissionId: rolePermissions.permissionId })
      .from(rolePermissions)
      .where(and(eq(rolePermissions.roleId, roleId), eq(rolePermissions.organizationId, orgId)));

    return { role, permissionIds: new Set(perms.map((p) => p.permissionId)) };
  });
}

/** Equipe de tráfego elencada em um cliente. */
/** Cargos que entram na Equipe do cliente (além do PM). */
export const TEAM_ROLE_KEYS = ["gestor_trafego", "cs"] as const;

/** Equipe do cliente (além do PM), com os cargos de equipe de cada um. */
export async function listClientMembers(clientId: string) {
  const rows = await tenantDb((tx) => tx
    .select({ id: users.id, name: users.name, roleKey: roles.key })
    .from(clientMembers)
    .innerJoin(users, eq(clientMembers.userId, users.id))
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .leftJoin(roles, eq(userRoles.roleId, roles.id))
    .where(and(eq(clientMembers.clientId, clientId), isMemberOfCurrentOrg))
    .orderBy(asc(users.name)));
  return groupRoles(rows);
}

/** Gestores de Tráfego e CS ativos (candidatos à equipe de um cliente). */
export async function listTeamCandidates() {
  const rows = await tenantDb((tx) => tx
    .select({ id: users.id, name: users.name, roleKey: roles.key })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(and(inArray(roles.key, [...TEAM_ROLE_KEYS]), isActiveMemberOfCurrentOrg))
    .orderBy(asc(users.name)));
  return groupRoles(rows);
}

function groupRoles(rows: { id: string; name: string; roleKey: string | null }[]) {
  const byId = new Map<string, { id: string; name: string; roleKeys: string[] }>();
  for (const r of rows) {
    const cur = byId.get(r.id) ?? { id: r.id, name: r.name, roleKeys: [] };
    if (r.roleKey && (TEAM_ROLE_KEYS as readonly string[]).includes(r.roleKey)) {
      cur.roleKeys.push(r.roleKey);
    }
    byId.set(r.id, cur);
  }
  return [...byId.values()];
}
