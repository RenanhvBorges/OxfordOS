import { requireAdminPage } from "@/lib/session";
import {
  listCollaborators,
  listPendingInvitations,
  listRoles,
} from "@/lib/queries";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { and, count, isNotNull, ne } from "drizzle-orm";
import { UsuariosClient } from "./users-client";

export default async function UsuariosPage() {
  await requireAdminPage();
  const [collaborators, pendingInvites, roles, openTaskRows] = await Promise.all([
    listCollaborators(),
    listPendingInvitations(),
    listRoles(),
    db
      .select({ userId: tasks.assigneeId, n: count() })
      .from(tasks)
      .where(and(isNotNull(tasks.assigneeId), ne(tasks.status, "concluida")))
      .groupBy(tasks.assigneeId),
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
