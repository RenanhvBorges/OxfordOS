import { systemDb } from "./db/system";
import { withTenant } from "./db/tenant";
import { users, accounts, organizationMembers, roles, userRoles, OXFORD_ORG_ID } from "@/db/schema";
import { auth } from "./auth";
import { and, eq, inArray } from "drizzle-orm";
import {
  addMembership,
  hasOtherActiveAdmin,
  lockTeam,
  membershipIn,
  updateMembership,
  type Exec,
} from "./org-members";
import { ADMIN_ROLE_KEYS } from "./rbac";

/** Hash de senha do próprio Better Auth. Lento de propósito: calcule FORA da transação. */
export async function hashPassword(password: string): Promise<string> {
  const ctx = await auth.$context;
  return ctx.password.hash(password);
}

/** Algum destes cargos dá acesso de administrador? (CEO/COO, decisão D8) */
export function hasAdminRole(roleKeys: string[]): boolean {
  return roleKeys.some((k) => (ADMIN_ROLE_KEYS as readonly string[]).includes(k));
}

/**
 * Cria usuário, filiação e credencial na transação recebida: ou os três
 * existem, ou nenhum. `users`, `accounts` e `organization_members` são
 * globais, então serve tanto uma transação de `systemDb` quanto a de `withTenant`.
 */
export async function insertCredentialUser(
  exec: Exec,
  params: {
    email: string;
    name: string;
    passwordHash: string;
    emailVerified: boolean;
    isAdmin: boolean;
    organizationId: string;
  },
): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const email = params.email.toLowerCase().trim();
  const existing = await exec.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) return { ok: false, error: EMAIL_IN_USE };

  const [created] = await exec
    .insert(users)
    .values({
      email,
      name: params.name.trim(),
      emailVerified: params.emailVerified,
      isAdmin: params.isAdmin,
    })
    .returning({ id: users.id });
  await addMembership(exec, {
    userId: created.id,
    organizationId: params.organizationId,
    isAdmin: params.isAdmin,
  });
  await exec.insert(accounts).values({
    userId: created.id,
    accountId: created.id,
    providerId: "credential",
    password: params.passwordHash,
  });
  return { ok: true, userId: created.id };
}

export const EMAIL_IN_USE = "Já existe um usuário com este e-mail.";

/**
 * Cria uma conta de colaborador com e-mail/senha diretamente, sem convite:
 * bootstrap do primeiro admin e dados de exemplo. Não depende do endpoint
 * público de sign-up (que fica desabilitado — colaboradores só entram por
 * convite).
 */
export async function createCredentialUser(params: {
  email: string;
  name: string;
  password: string;
  emailVerified?: boolean;
  isAdmin?: boolean;
  /** Organização da filiação. Sem valor: Oxford (bootstrap/seed). */
  organizationId?: string;
}): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const passwordHash = await hashPassword(params.password);
  return systemDb.transaction((tx) =>
    insertCredentialUser(tx, {
      email: params.email,
      name: params.name,
      passwordHash,
      emailVerified: params.emailVerified ?? false,
      isAdmin: params.isAdmin ?? false,
      organizationId: params.organizationId ?? OXFORD_ORG_ID,
    }),
  );
}

// ---------------------------------------------------------------------------
// Administração de colaboradores (Admin → Usuários)
//
// `users` e `organization_members` são globais, então o RLS não protege estas
// escritas: a trava é a filiação. Um admin só mexe na filiação da SUA
// organização. Toda mudança passa por `lockTeam` (uma por vez por organização)
// e nenhuma deixa a organização sem administrador ativo.
// ---------------------------------------------------------------------------

export type MemberChange = "ok" | "nao_membro" | "ultimo_admin";

/** O usuário é membro da organização? */
export async function isMemberOf(organizationId: string, userId: string): Promise<boolean> {
  return Boolean(await membershipIn(systemDb, organizationId, userId));
}

/** Já existe conta com este e-mail? (e-mail é único no sistema inteiro). */
export async function emailInUse(email: string): Promise<boolean> {
  const [row] = await systemDb
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email.toLowerCase().trim()))
    .limit(1);
  return Boolean(row);
}

/** Ativa/desativa um colaborador na organização. */
export async function setMemberActive(
  organizationId: string,
  userId: string,
  isActive: boolean,
): Promise<MemberChange> {
  return systemDb.transaction(async (tx) => {
    await lockTeam(tx, organizationId);
    const member = await membershipIn(tx, organizationId, userId);
    if (!member) return "nao_membro";
    const losesAdmin = !isActive && member.isAdmin && member.isActive;
    if (losesAdmin && !(await hasOtherActiveAdmin(tx, organizationId, userId))) return "ultimo_admin";
    await updateMembership(tx, organizationId, userId, { isActive });
    return "ok";
  });
}

/**
 * Substitui os cargos do colaborador na organização e recalcula se ele é
 * admin (decisão D8), tudo na mesma transação. Só entram cargos ativos da
 * própria organização (os ids vêm do navegador).
 */
export async function setMemberRoles(
  organizationId: string,
  userId: string,
  requestedRoleIds: string[],
): Promise<MemberChange> {
  return withTenant(organizationId, async (tx) => {
    await lockTeam(tx, organizationId);
    const member = await membershipIn(tx, organizationId, userId);
    if (!member) return "nao_membro";

    const newRoles =
      requestedRoleIds.length === 0
        ? []
        : await tx
            .select({ id: roles.id, key: roles.key })
            .from(roles)
            .where(
              and(
                eq(roles.organizationId, organizationId),
                inArray(roles.id, requestedRoleIds),
                eq(roles.isActive, true),
              ),
            );
    const isAdmin = hasAdminRole(newRoles.map((r) => r.key));
    const losesAdmin = !isAdmin && member.isAdmin && member.isActive;
    if (losesAdmin && !(await hasOtherActiveAdmin(tx, organizationId, userId))) return "ultimo_admin";

    await tx
      .delete(userRoles)
      .where(and(eq(userRoles.userId, userId), eq(userRoles.organizationId, organizationId)));
    if (newRoles.length > 0) {
      await tx
        .insert(userRoles)
        .values(newRoles.map((r) => ({ organizationId, userId, roleId: r.id })));
    }
    await updateMembership(tx, organizationId, userId, { isAdmin });
    return "ok";
  });
}

/**
 * Exclui um colaborador da organização (conta, sessões e cargos). Recusa se
 * ele não for membro, se pertencer também a outra organização (a conta é
 * global; nesse caso, desative) ou se for o último administrador ativo.
 */
export async function deleteMember(
  organizationId: string,
  userId: string,
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  return systemDb.transaction(async (tx) => {
    await lockTeam(tx, organizationId);
    const rows = await tx
      .select({
        organizationId: organizationMembers.organizationId,
        isAdmin: organizationMembers.isAdmin,
        isActive: organizationMembers.isActive,
        name: users.name,
      })
      .from(organizationMembers)
      .innerJoin(users, eq(users.id, organizationMembers.userId))
      .where(eq(organizationMembers.userId, userId));
    const target = rows.find((r) => r.organizationId === organizationId);
    if (!target) return { ok: false as const, error: "Colaborador não encontrado." };
    if (rows.length > 1) {
      return {
        ok: false as const,
        error: "Este colaborador também pertence a outra organização; não pode ser excluído daqui. Desative-o.",
      };
    }
    if (target.isAdmin && target.isActive && !(await hasOtherActiveAdmin(tx, organizationId, userId))) {
      return { ok: false as const, error: "Este é o único administrador ativo; não pode ser excluído." };
    }
    // Tarefas dele ficam sem responsável (FK set null); a UI avisa antes.
    await tx.delete(users).where(eq(users.id, userId));
    return { ok: true as const, name: target.name };
  });
}
