import "server-only";
import { db, type DbExecutor } from "@/db";
import {
  invitations,
  invitationRoles,
  users,
  userRoles,
} from "@/db/schema";
import { createCredentialUser } from "./users";
import { ADMIN_ROLE_KEYS } from "./rbac";
import { eq, and, isNull, gt } from "drizzle-orm";
import { generateToken, hashToken } from "./tokens";
import { getAppUrl } from "./app-url";

const INVITE_TTL_DAYS = 7;

/** URL pública de aceite de um convite (com o token bruto). */
export function invitationUrl(token: string): string {
  return `${getAppUrl()}/convite/${token}`;
}

/**
 * Cria um convite de colaborador (seção 6.1 do PRD). Não há envio de e-mail:
 * o Admin copia o link de convite na UI (`/admin/usuarios`) e o entrega pelo
 * canal que preferir (WhatsApp, Slack etc.).
 *
 * O banco guarda só o hash do token: o link é devolvido UMA vez, aqui. Para
 * recuperar um link perdido, gera-se um novo (`regenerateInvitationLink`).
 */
export async function createInvitation(params: {
  email: string;
  name: string;
  roleIds: string[];
  invitedBy: string;
}) {
  const { token, hash } = generateToken();
  const expiresAt = new Date(
    Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000,
  );

  const [invite] = await db
    .insert(invitations)
    .values({
      email: params.email.toLowerCase().trim(),
      name: params.name.trim(),
      token: hash,
      invitedBy: params.invitedBy,
      expiresAt,
    })
    .returning();

  if (params.roleIds.length > 0) {
    await db.insert(invitationRoles).values(
      params.roleIds.map((roleId) => ({ invitationId: invite.id, roleId })),
    );
  }

  return { invite, url: invitationUrl(token) };
}

/**
 * Gera um link novo para um convite pendente (o anterior deixa de valer) e
 * renova a validade. Retorna null se o convite não existe ou já foi aceito.
 */
export async function regenerateInvitationLink(invitationId: string) {
  const { token, hash } = generateToken();
  const [invite] = await db
    .update(invitations)
    .set({
      token: hash,
      expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000),
    })
    .where(and(eq(invitations.id, invitationId), isNull(invitations.acceptedAt)))
    .returning();
  return invite ? invitationUrl(token) : null;
}

/** Busca um convite válido (não aceito, não expirado) pelo token. */
export async function getValidInvitation(token: string) {
  const [invite] = await db
    .select()
    .from(invitations)
    .where(
      and(
        eq(invitations.token, hashToken(token)),
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return invite ?? null;
}

/**
 * Aceita um convite: cria a conta (e-mail/senha), atribui os cargos
 * escolhidos e marca o convite como aceito — tudo numa transação. Se qualquer
 * passo falhar, nada fica gravado (sem usuário criado sem cargos e convite
 * inutilizado). O convite é "travado" primeiro com um UPDATE condicional:
 * dois envios simultâneos não criam duas contas.
 */
export async function acceptInvitation(params: {
  token: string;
  password: string;
}) {
  type Result = { ok: true; userId: string } | { ok: false; error: string };

  try {
    return await db.transaction(async (tx): Promise<Result> => {
      const [invite] = await tx
        .update(invitations)
        .set({ acceptedAt: new Date() })
        .where(
          and(
            eq(invitations.token, hashToken(params.token)),
            isNull(invitations.acceptedAt),
            gt(invitations.expiresAt, new Date()),
          ),
        )
        .returning();
      if (!invite) fail("Convite inválido ou expirado.");

      // E-mail já verificado: o link prova posse.
      const created = await createCredentialUser(
        {
          email: invite.email,
          name: invite.name,
          password: params.password,
          emailVerified: true,
        },
        tx,
      );
      if (!created.ok) fail(created.error);
      const userId = created.userId;

      const roleLinks = await tx
        .select()
        .from(invitationRoles)
        .where(eq(invitationRoles.invitationId, invite.id));
      if (roleLinks.length > 0) {
        await tx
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
      await syncAdminFlag(userId, tx);
      return { ok: true, userId };
    });
  } catch (err) {
    if (err instanceof InviteError) return { ok: false as const, error: err.message };
    throw err;
  }
}

/** Erro de negócio que aborta a transação de aceite com mensagem legível. */
class InviteError extends Error {}

function fail(message: string): never {
  throw new InviteError(message);
}

/**
 * Recalcula a flag is_admin de um usuário a partir dos seus cargos.
 * Chamado ao aceitar convite e sempre que o Admin altera cargos.
 */
export async function syncAdminFlag(userId: string, tx: DbExecutor = db) {
  // Resolve as chaves dos cargos do usuário.
  const roleKeys = await tx.query.userRoles.findMany({
    where: eq(userRoles.userId, userId),
    with: { role: true },
  });

  const isAdmin = roleKeys.some((ur) =>
    (ADMIN_ROLE_KEYS as readonly string[]).includes(ur.role.key),
  );

  await tx.update(users).set({ isAdmin }).where(eq(users.id, userId));
  return isAdmin;
}
