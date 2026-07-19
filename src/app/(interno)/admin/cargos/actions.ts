"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { rolePermissions } from "@/db/schema";
import { requireAdmin } from "@/lib/session";
import { eq } from "drizzle-orm";

/**
 * Substitui o conjunto de permissões de um cargo. É isto que torna as
 * permissões orientadas a dados (requisito §9): o Admin edita pela UI, sem
 * deploy, e o efeito é imediato para todos os usuários daquele cargo.
 */
export async function updateRolePermissionsAction(
  roleId: string,
  permissionIds: string[],
): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();

  await db.transaction(async (tx) => {
    await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
    if (permissionIds.length > 0) {
      await tx
        .insert(rolePermissions)
        .values(permissionIds.map((permissionId) => ({ roleId, permissionId })))
        .onConflictDoNothing();
    }
  });

  revalidatePath("/admin/cargos");
  return { ok: true };
}
