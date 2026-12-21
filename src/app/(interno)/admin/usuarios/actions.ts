"use server";

import { revalidatePath } from "next/cache";
import { userRoles, invitations } from "@/db/schema";
import { requireAdmin } from "@/lib/session";
import { createInvitation, syncAdminFlag } from "@/lib/invitations";
import { onlyActiveRoleIds } from "@/lib/queries";
import { deleteMember, emailInUse, memberStatus, setMemberActive } from "@/lib/users";
import { withTenant } from "@/lib/db/tenant";
import { and, eq, isNull } from "drizzle-orm";

export type ActionResult = { ok: boolean; error?: string; message?: string };

const MEMBER_ERROR = {
  nao_membro: "Colaborador não encontrado.",
  outra_org: "Este colaborador também pertence a outra organização; não pode ser alterado daqui.",
} as const;

export async function inviteCollaboratorAction(
  formData: FormData,
): Promise<ActionResult> {
  const admin = await requireAdmin();
  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim();
  const roleIds = await onlyActiveRoleIds(
    formData.getAll("roleIds").map(String).filter(Boolean),
  );

  if (!name || !email) {
    return { ok: false, error: "Nome e e-mail são obrigatórios." };
  }

  // Não convidar quem já tem conta (o e-mail é único no sistema).
  if (await emailInUse(email)) {
    return { ok: false, error: "Já existe um colaborador com este e-mail." };
  }

  await createInvitation({
    organizationId: admin.organizationId,
    name,
    email,
    roleIds,
    invitedBy: admin.id,
  });

  revalidatePath("/admin/usuarios");
  return { ok: true, message: `Convite enviado para ${email}.` };
}

export async function setUserActiveAction(
  userId: string,
  isActive: boolean,
): Promise<ActionResult> {
  const admin = await requireAdmin();
  // Um admin não pode desativar a si mesmo (evita se trancar para fora).
  if (userId === admin.id && !isActive) {
    return { ok: false, error: "Você não pode desativar a si mesmo." };
  }
  const status = await setMemberActive(admin.organizationId, userId, isActive);
  if (status !== "ok") return { ok: false, error: MEMBER_ERROR[status] };
  revalidatePath("/admin/usuarios");
  return { ok: true };
}

export async function updateUserRolesAction(
  userId: string,
  requestedRoleIds: string[],
): Promise<ActionResult> {
  const admin = await requireAdmin();
  const orgId = admin.organizationId;
  // A troca de cargos recalcula users.is_admin (global): mesma trava.
  const status = await memberStatus(orgId, userId);
  if (status !== "ok") return { ok: false, error: MEMBER_ERROR[status] };
  const roleIds = await onlyActiveRoleIds(requestedRoleIds);

  // Substitui o conjunto de cargos do usuário nesta organização.
  await withTenant(orgId, async (tx) => {
    await tx
      .delete(userRoles)
      .where(and(eq(userRoles.userId, userId), eq(userRoles.organizationId, orgId)));
    if (roleIds.length > 0) {
      await tx
        .insert(userRoles)
        .values(roleIds.map((roleId) => ({ organizationId: orgId, userId, roleId })))
        .onConflictDoNothing();
    }
  });

  // Recalcula a flag de admin a partir dos novos cargos (decisão D8).
  await syncAdminFlag(userId, orgId);

  revalidatePath("/admin/usuarios");
  return { ok: true, message: "Cargos atualizados." };
}

/** Cancela um convite pendente (o link deixa de funcionar). */
export async function deleteInvitationAction(
  invitationId: string,
): Promise<ActionResult> {
  const admin = await requireAdmin();
  const orgId = admin.organizationId;
  // Só convites ainda não aceitos; os cargos do convite caem em cascata.
  await withTenant(orgId, (tx) =>
    tx
      .delete(invitations)
      .where(
        and(
          eq(invitations.id, invitationId),
          eq(invitations.organizationId, orgId),
          isNull(invitations.acceptedAt),
        ),
      ),
  );
  revalidatePath("/admin/usuarios");
  return { ok: true, message: "Convite excluído." };
}

/**
 * Exclui o colaborador definitivamente (conta, sessões e cargos). O histórico
 * fica: tarefas dele ficam sem responsável e o autor nas atividades some.
 */
export async function deleteUserAction(userId: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (userId === admin.id) {
    return { ok: false, error: "Você não pode excluir a si mesmo." };
  }
  const res = await deleteMember(admin.organizationId, userId);
  if (!res.ok) return res;
  revalidatePath("/admin/usuarios");
  revalidatePath("/");
  return { ok: true, message: `Colaborador "${res.name}" excluído.` };
}
