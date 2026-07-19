import "server-only";
import { randomBytes } from "crypto";
import { db } from "@/db";
import {
  invitations,
  invitationRoles,
  users,
  userRoles,
} from "@/db/schema";
import { createCredentialUser } from "./users";
import { sendEmail } from "./email";
import { ADMIN_ROLE_KEYS } from "./rbac";
import { eq, and, isNull, gt } from "drizzle-orm";

const INVITE_TTL_DAYS = 7;

/**
 * Cria um convite de colaborador e dispara o e-mail com o link de aceite.
 * Chamado pelo Admin (seção 6.1 do PRD).
 */
export async function createInvitation(params: {
  email: string;
  name: string;
  roleIds: string[];
  invitedBy: string;
}) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(
    Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000,
  );

  const [invite] = await db
    .insert(invitations)
    .values({
      email: params.email.toLowerCase().trim(),
      name: params.name.trim(),
      token,
      invitedBy: params.invitedBy,
      expiresAt,
    })
    .returning();

  if (params.roleIds.length > 0) {
    await db.insert(invitationRoles).values(
      params.roleIds.map((roleId) => ({ invitationId: invite.id, roleId })),
    );
  }

  const url = `${process.env.APP_URL}/convite/${token}`;
  await sendEmail({
    to: invite.email,
    subject: "Convite para o OxfordOS",
    body: `Olá, ${invite.name}!\n\nVocê foi convidado(a) para o OxfordOS.\nAtive seu acesso e defina sua senha:\n${url}\n\nEste convite expira em ${INVITE_TTL_DAYS} dias.`,
  });

  return invite;
}

/** Busca um convite válido (não aceito, não expirado) pelo token. */
export async function getValidInvitation(token: string) {
  const [invite] = await db
    .select()
    .from(invitations)
    .where(
      and(
        eq(invitations.token, token),
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return invite ?? null;
}

/**
 * Aceita um convite: cria a conta (e-mail/senha) via Better Auth, atribui os
 * cargos escolhidos e marca o convite como aceito. Idempotência garantida
 * porque getValidInvitation ignora convites já aceitos.
 */
export async function acceptInvitation(params: {
  token: string;
  password: string;
}) {
  const invite = await getValidInvitation(params.token);
  if (!invite) {
    return { ok: false as const, error: "Convite inválido ou expirado." };
  }

  // Cria usuário + conta de credencial (e-mail já verificado: o link prova posse).
  const created = await createCredentialUser({
    email: invite.email,
    name: invite.name,
    password: params.password,
    emailVerified: true,
  });
  if (!created.ok) {
    return { ok: false as const, error: created.error };
  }
  const userId = created.userId;

  // Cargos definidos no convite.
  const roleLinks = await db
    .select()
    .from(invitationRoles)
    .where(eq(invitationRoles.invitationId, invite.id));

  if (roleLinks.length > 0) {
    await db
      .insert(userRoles)
      .values(
        roleLinks.map((r) => ({
          userId,
          roleId: r.roleId,
          assignedBy: invite.invitedBy ?? undefined,
        })),
      )
      .onConflictDoNothing();
  }

  // Promove a admin se recebeu um cargo de admin (CEO/COO — decisão D8).
  await syncAdminFlag(userId);

  // Marca convite como aceito.
  await db
    .update(invitations)
    .set({ acceptedAt: new Date() })
    .where(eq(invitations.id, invite.id));

  return { ok: true as const, userId };
}

/**
 * Recalcula a flag is_admin de um usuário a partir dos seus cargos.
 * Chamado ao aceitar convite e sempre que o Admin altera cargos.
 */
export async function syncAdminFlag(userId: string) {
  // Resolve as chaves dos cargos do usuário.
  const roleKeys = await db.query.userRoles.findMany({
    where: eq(userRoles.userId, userId),
    with: { role: true },
  });

  const isAdmin = roleKeys.some((ur) =>
    (ADMIN_ROLE_KEYS as readonly string[]).includes(ur.role.key),
  );

  await db.update(users).set({ isAdmin }).where(eq(users.id, userId));
  return isAdmin;
}
