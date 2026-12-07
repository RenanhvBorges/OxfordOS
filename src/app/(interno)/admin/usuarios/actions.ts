"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { users, userRoles, invitations } from "@/db/schema";
import { requireAdmin } from "@/lib/session";
import {
  createInvitation,
  regenerateInvitationLink,
  syncAdminFlag,
} from "@/lib/invitations";
import { onlyActiveRoleIds } from "@/lib/queries";
import { and, eq, isNull, ne } from "drizzle-orm";

export type ActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
  /** Link de convite (só existe na resposta: o banco guarda o hash). */
  url?: string;
};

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
  if (name.length > 120 || email.length > 254 || !email.includes("@")) {
    return { ok: false, error: "Nome ou e-mail inválido." };
  }

  // Não convidar quem já é colaborador.
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email.toLowerCase()))
    .limit(1);
  if (existing.length > 0) {
    return { ok: false, error: "Já existe um colaborador com este e-mail." };
  }

  const { url } = await createInvitation({
    name,
    email,
    roleIds,
    invitedBy: admin.id,
  });

  revalidatePath("/admin/usuarios");
  return {
    ok: true,
    url,
    message: `Convite criado para ${email}. Link copiado: envie para a pessoa (vale 7 dias).`,
  };
}

/** Gera um novo link para um convite pendente (o anterior deixa de valer). */
export async function regenerateInviteLinkAction(
  invitationId: string,
): Promise<ActionResult> {
  await requireAdmin();
  const url = await regenerateInvitationLink(invitationId);
  if (!url) return { ok: false, error: "Convite não encontrado ou já aceito." };
  revalidatePath("/admin/usuarios");
  return { ok: true, url, message: "Novo link copiado. O link anterior não vale mais." };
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
  await db.update(users).set({ isActive }).where(eq(users.id, userId));
  revalidatePath("/admin/usuarios");
  return { ok: true };
}

export async function updateUserRolesAction(
  userId: string,
  requestedRoleIds: string[],
): Promise<ActionResult> {
  await requireAdmin();
  const roleIds = await onlyActiveRoleIds(requestedRoleIds);

  // Substitui o conjunto de cargos do usuário.
  await db.transaction(async (tx) => {
    await tx.delete(userRoles).where(eq(userRoles.userId, userId));
    if (roleIds.length > 0) {
      await tx
        .insert(userRoles)
        .values(roleIds.map((roleId) => ({ userId, roleId })))
        .onConflictDoNothing();
    }
  });

  // Recalcula a flag de admin a partir dos novos cargos (decisão D8).
  await syncAdminFlag(userId);

  revalidatePath("/admin/usuarios");
  return { ok: true, message: "Cargos atualizados." };
}

/** Cancela um convite pendente (o link deixa de funcionar). */
export async function deleteInvitationAction(
  invitationId: string,
): Promise<ActionResult> {
  await requireAdmin();
  // Só convites ainda não aceitos; os cargos do convite caem em cascata.
  await db
    .delete(invitations)
    .where(and(eq(invitations.id, invitationId), isNull(invitations.acceptedAt)));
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
  const [target] = await db
    .select({ id: users.id, name: users.name, isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!target) return { ok: false, error: "Colaborador não encontrado." };

  // Nunca deixar o sistema sem nenhum administrador ativo.
  if (target.isAdmin) {
    const others = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.isAdmin, true), eq(users.isActive, true), ne(users.id, userId)))
      .limit(1);
    if (others.length === 0) {
      return { ok: false, error: "Este é o único administrador ativo; não pode ser excluído." };
    }
  }

  // Tarefas dele ficam sem responsável (FK set null); a UI avisa antes.
  await db.delete(users).where(eq(users.id, userId));
  revalidatePath("/admin/usuarios");
  revalidatePath("/");
  return { ok: true, message: `Colaborador "${target.name}" excluído.` };
}
