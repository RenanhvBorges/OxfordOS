import { requireAdminPage } from "@/lib/session";
import { listRoles, listPermissions } from "@/lib/queries";
import { db } from "@/db";
import { rolePermissions } from "@/db/schema";
import { CargosClient } from "./cargos-client";

export default async function CargosPage() {
  await requireAdminPage();
  const [roles, permissions, allLinks] = await Promise.all([
    listRoles(),
    listPermissions(),
    db.select().from(rolePermissions),
  ]);

  // Mapa cargo → conjunto de permissões atuais.
  const permsByRole = new Map<string, string[]>();
  for (const link of allLinks) {
    const arr = permsByRole.get(link.roleId) ?? [];
    arr.push(link.permissionId);
    permsByRole.set(link.roleId, arr);
  }

  return (
    <CargosClient
      roles={roles.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        sector: r.sector,
        permissionIds: permsByRole.get(r.id) ?? [],
      }))}
      permissions={permissions.map((p) => ({
        id: p.id,
        key: p.key,
        module: p.module,
        description: p.description,
      }))}
    />
  );
}
