import {
  listCollaborators,
  listPendingInvitations,
  listRoles,
} from "@/lib/queries";
import { tenantDb } from "@/lib/tenant-context";
import { tasks } from "@/db/schema";
import { and, count, eq, isNotNull, ne } from "drizzle-orm";
import { UsuariosClient } from "./users-client";

export default async function UsuariosPage() {
  const [collaborators, pendingInvites, roles, openTaskRows] = await Promise.all([
    listCollaborators(),
    listPendingInvitations(),
    listRoles(),
    tenantDb((tx, orgId) =>
      tx
        .select({ userId: tasks.assigneeId, n: count() })
        .from(tasks)
        .where(
          and(
            eq(tasks.organizationId, orgId),
            isNotNull(tasks.assigneeId),
            ne(tasks.status, "concluida"),
          ),
        )
        .groupBy(tasks.assigneeId),
    ),
  ]);
  const openTasks = new Map(openTaskRows.map((r) => [r.userId, r.n]));

  return (
    <UsuariosClient
      collaborators={collaborators.map((c) => ({
        id: c.id,
        name: c.name,
        email: c.email,
        isAdmin: c.isAdmin,
        isActive: c.isActive,
        roleKeys: c.roles.map((r) => r.key),
        openTasks: openTasks.get(c.id) ?? 0,
      }))}
      pendingInvites={pendingInvites.map((i) => ({
        id: i.id,
        name: i.name,
        email: i.email,
        token: i.token,
        expiresAt: i.expiresAt.toISOString(),
      }))}
      roles={roles.map((r) => ({ id: r.id, key: r.key, name: r.name }))}
    />
  );
}
