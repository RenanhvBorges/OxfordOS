import "server-only";
import { randomBytes } from "crypto";
import {
  invitations,
  invitationRoles,
  roles,
  users,
  userRoles,
} from "@/db/schema";
import { createCredentialUser } from "./users";
import { ADMIN_ROLE_KEYS } from "./rbac";
import { mirrorUserFlags } from "./org-members";
import { orgOfInvitation, systemDb } from "./db/system";
import { withTenant } from "./db/tenant";
import { eq, and, isNull, gt, inArray } from "drizzle-orm";

const INVITE_TTL_DAYS = 7;

/**
 * Cria um convite de colaborador (seção 6.1 do PRD). Não há envio de e-mail:
 * o Admin copia o link de convite na UI (`/admin/usuarios`) e o entrega pelo
 * canal que preferir (WhatsApp, Slack etc.).
 *
 * `roleIds` precisam ser cargos da organização (quem chama filtra com
 * `onlyActiveRoleIds`); mesmo assim, aqui só entram os da organização.
 */
export async function createInvitation(params: {
  organizationId: string;
  email: string;
  name: string;
  roleIds: string[];
  invitedBy: string;
}) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(
    Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000,
  );
  const orgId = params.organizationId;

  return withTenant(orgId, async (tx) => {
    const [invite] = await tx
      .insert(invitations)
      .values({
        organizationId: orgId,
        email: params.email.toLowerCase().trim(),
        name: params.name.trim(),
        token,
        invitedBy: params.invitedBy,
        expiresAt,
      })
      .returning();

    const roleIds =
      params.roleIds.length === 0
        ? []
        : (
            await tx
              .select({ id: roles.id })
              .from(roles)
              .where(and(inArray(roles.id, params.roleIds), eq(roles.organizationId, orgId)))
          ).map((r) => r.id);
    if (roleIds.length > 0) {
      await tx.insert(invitationRoles).values(
        roleIds.map((roleId) => ({ organizationId: orgId, invitationId: invite.id, roleId })),
      );
    }
    return invite;
  });
}

/**
 * Busca um convite válido (não aceito, não expirado) pelo token. Acesso de
 * sistema: quem abre o link ainda não tem organização — é o convite que diz.
 */
export async function getValidInvitation(token: string) {
  // A função de sistema só diz de qual organização é o token; a leitura roda nela.
  const orgId = await orgOfInvitation(token);
  if (!orgId) return null;
  const [invite] = await withTenant(orgId, (tx) =>
    tx
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.organizationId, orgId),
          eq(invitations.token, token),
          isNull(invitations.acceptedAt),
          gt(invitations.expiresAt, new Date()),
        ),
      )
      .limit(1),
  );
  return invite ?? null;
}

/**
 * Aceita um convite: cria a conta (e-mail/senha) na organização do convite,
 * atribui os cargos escolhidos e marca o convite como aceito. Idempotência
 * garantida porque getValidInvitation ignora convites já aceitos (e um 2º
 * aceite simultâneo esbarra no e-mail já cadastrado).
 */
export async function acceptInvitation(params: {
  token: string;
  password: string;
}) {
  const invite = await getValidInvitation(params.token);
  if (!invite) {
    return { ok: false as const, error: "Convite inválido ou expirado." };
  }
  const orgId = invite.organizationId;

  // Cria usuário + conta de credencial (e-mail já verificado: o link prova posse).
  const created = await createCredentialUser({
    email: invite.email,
    name: invite.name,
    password: params.password,
    emailVerified: true,
    organizationId: orgId,
  });
  if (!created.ok) {
    return { ok: false as const, error: created.error };
  }
  const userId = created.userId;

  await withTenant(orgId, async (tx) => {
    // Cargos definidos no convite (só os da organização do convite).
    const roleLinks = await tx
      .select({ roleId: invitationRoles.roleId })
      .from(invitationRoles)
      .innerJoin(roles, eq(roles.id, invitationRoles.roleId))
      .where(
        and(
          eq(invitationRoles.invitationId, invite.id),
          eq(invitationRoles.organizationId, orgId),
          eq(roles.organizationId, orgId),
        ),
      );

    if (roleLinks.length > 0) {
      await tx
        .insert(userRoles)
        .values(
          roleLinks.map((r) => ({
            organizationId: orgId,
            userId,
            roleId: r.roleId,
            assignedBy: invite.invitedBy ?? undefined,
          })),
        )
        .onConflictDoNothing();
    }
  });

  // Promove a admin se recebeu um cargo de admin (CEO/COO — decisão D8).
  await syncAdminFlag(userId, orgId);

  // Marca o convite como aceito por último (mesma ordem de antes da 2b5).
  // Pendência: usuário, cargos e convite ainda não são uma transação só;
  // se algo falhar no meio, sobra conta sem cargos (ver docs/escala).
  await withTenant(orgId, (tx) =>
    tx
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invitations.id, invite.id), eq(invitations.organizationId, orgId))),
  );

  return { ok: true as const, userId };
}

/**
 * Recalcula a flag is_admin de um usuário a partir dos seus cargos na
 * organização. Chamado ao aceitar convite e sempre que o Admin altera cargos.
 */
export async function syncAdminFlag(userId: string, organizationId: string) {
  const roleRows = await withTenant(organizationId, (tx) =>
    tx
      .select({ key: roles.key })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(
        and(
          eq(userRoles.userId, userId),
          eq(userRoles.organizationId, organizationId),
          eq(roles.organizationId, organizationId),
        ),
      ),
  );

  const isAdmin = roleRows.some((r) =>
    (ADMIN_ROLE_KEYS as readonly string[]).includes(r.key),
  );

  // `users` e `organization_members` são globais: acesso de sistema.
  await systemDb.transaction(async (tx) => {
    await tx.update(users).set({ isAdmin }).where(eq(users.id, userId));
    await mirrorUserFlags(userId, tx);
  });
  return isAdmin;
}
