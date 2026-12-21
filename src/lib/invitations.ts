import "server-only";
import { randomBytes } from "crypto";
import {
  invitations,
  invitationRoles,
  roles,
  userRoles,
} from "@/db/schema";
import { EMAIL_IN_USE, hasAdminRole, hashPassword, insertCredentialUser } from "./users";
import { orgOfInvitation } from "./db/system";
import { withTenant } from "./db/tenant";
import { eq, and, isNull, gt, inArray } from "drizzle-orm";

const INVITE_TTL_DAYS = 7;
const INVALID_INVITE = "Convite inválido ou expirado.";

/** Convite da organização com este token, não aceito e no prazo. */
const openInvitation = (organizationId: string, token: string) =>
  and(
    eq(invitations.organizationId, organizationId),
    eq(invitations.token, token),
    isNull(invitations.acceptedAt),
    gt(invitations.expiresAt, new Date()),
  );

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
    tx.select().from(invitations).where(openInvitation(orgId, token)).limit(1),
  );
  return invite ?? null;
}

/**
 * Aceita um convite: cria a conta (e-mail/senha) na organização do convite,
 * atribui os cargos escolhidos e marca o convite como aceito, tudo numa
 * transação só. Se algo falhar no meio, nada fica gravado e o link continua
 * valendo.
 *
 * O convite é relido com `FOR UPDATE`: um 2º aceite simultâneo espera o 1º
 * terminar e então já o encontra aceito.
 */
export async function acceptInvitation(params: {
  token: string;
  password: string;
}): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  // Conferido antes do hash da senha, que é caro, e de novo dentro da transação.
  const found = await getValidInvitation(params.token);
  if (!found) return { ok: false, error: INVALID_INVITE };
  const orgId = found.organizationId;
  const passwordHash = await hashPassword(params.password);

  try {
    return await withTenant(orgId, async (tx) => {
      const [invite] = await tx
        .select()
        .from(invitations)
        .where(openInvitation(orgId, params.token))
        .for("update");
      if (!invite) return { ok: false as const, error: INVALID_INVITE };

      // Cargos definidos no convite (só os da organização do convite).
      const inviteRoles = await tx
        .select({ id: roles.id, key: roles.key })
        .from(invitationRoles)
        .innerJoin(roles, eq(roles.id, invitationRoles.roleId))
        .where(
          and(
            eq(invitationRoles.invitationId, invite.id),
            eq(invitationRoles.organizationId, orgId),
            eq(roles.organizationId, orgId),
          ),
        );

      const created = await insertCredentialUser(tx, {
        email: invite.email,
        name: invite.name,
        passwordHash,
        emailVerified: true, // o link prova posse
        isAdmin: hasAdminRole(inviteRoles.map((r) => r.key)),
        organizationId: orgId,
      });
      if (!created.ok) return created;

      if (inviteRoles.length > 0) {
        await tx.insert(userRoles).values(
          inviteRoles.map((r) => ({
            organizationId: orgId,
            userId: created.userId,
            roleId: r.id,
            assignedBy: invite.invitedBy ?? undefined,
          })),
        );
      }
      await tx
        .update(invitations)
        .set({ acceptedAt: new Date() })
        .where(and(eq(invitations.id, invite.id), eq(invitations.organizationId, orgId)));
      return created;
    });
  } catch (err) {
    // Dois convites para o mesmo e-mail aceitos ao mesmo tempo: o banco barra o 2º.
    if (isEmailTaken(err)) return { ok: false, error: EMAIL_IN_USE };
    throw err;
  }
}

/** Violação da unicidade de `users.email` (o Drizzle embrulha o erro do driver em `cause`). */
function isEmailTaken(err: unknown): boolean {
  const e = (err instanceof Error && err.cause ? err.cause : err) as {
    code?: string;
    constraint_name?: string;
  };
  return e?.code === "23505" && e.constraint_name === "users_email_unique";
}
