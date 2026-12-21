"use server";

import { revalidatePath } from "next/cache";
import { permissions, rolePermissions, roles } from "@/db/schema";
import { requireAdmin } from "@/lib/session";
import { withTenant } from "@/lib/db/tenant";
import { and, eq, inArray } from "drizzle-orm";

/**
 * Substitui o conjunto de permissões de um cargo. É isto que torna as
 * permissões orientadas a dados (requisito §9): o Admin edita pela UI, sem
 * deploy, e o efeito é imediato para todos os usuários daquele cargo.
 */
export async function updateRolePermissionsAction(
  roleId: string,
  permissionIds: string[],
): Promise<{ ok: boolean; error?: string }> {
  const admin = await requireAdmin();
  const orgId = admin.organizationId;

  const ok = await withTenant(orgId, async (tx) => {
    // O cargo precisa ser da organização do admin.
    const [role] = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.id, roleId), eq(roles.organizationId, orgId)))
      .limit(1);
    if (!role) return false;

    // Só ids que existem no catálogo (global) de permissões.
    const valid =
      permissionIds.length === 0
        ? []
        : (
            await tx
              .select({ id: permissions.id })
              .from(permissions)
              .where(inArray(permissions.id, permissionIds))
          ).map((p) => p.id);

    await tx
      .delete(rolePermissions)
      .where(and(eq(rolePermissions.roleId, roleId), eq(rolePermissions.organizationId, orgId)));
    if (valid.length > 0) {
      await tx
        .insert(rolePermissions)
        .values(valid.map((permissionId) => ({ organizationId: orgId, roleId, permissionId })))
        .onConflictDoNothing();
    }
    return true;
  });
  if (!ok) return { ok: false, error: "Cargo não encontrado." };

  revalidatePath("/admin/cargos");
  return { ok: true };
}
