import {
  listCollaborators,
  listPendingInvitations,
  listRoles,
} from "@/lib/queries";
import { UsuariosClient } from "./users-client";

export default async function UsuariosPage() {
  const [collaborators, pendingInvites, roles] = await Promise.all([
    listCollaborators(),
    listPendingInvitations(),
    listRoles(),
  ]);

  return (
    <UsuariosClient
      collaborators={collaborators.map((c) => ({
        id: c.id,
        name: c.name,
        email: c.email,
        isAdmin: c.isAdmin,
        isActive: c.isActive,
        roleKeys: c.roles.map((r) => r.key),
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
