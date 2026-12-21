import { systemDb } from "./db/system";
import { users, accounts, organizationMembers } from "@/db/schema";
import { auth } from "./auth";
import { and, eq, ne } from "drizzle-orm";
import { addMembership, mirrorUserFlags } from "./org-members";

/**
 * Cria uma conta de colaborador com e-mail/senha diretamente (usuário +
 * account de credencial), usando o hasher do próprio Better Auth.
 *
 * Isto é usado tanto pelo aceite de convite quanto pelo bootstrap do primeiro
 * admin, e não depende do endpoint público de sign-up (que fica desabilitado —
 * colaboradores só entram por convite).
 */
export async function createCredentialUser(params: {
  email: string;
  name: string;
  password: string;
  emailVerified?: boolean;
  isAdmin?: boolean;
  /** Organização da filiação. Convite: a do convite. Sem valor: Oxford (bootstrap/seed). */
  organizationId?: string;
}): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const email = params.email.toLowerCase().trim();

  const existing = await systemDb
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing.length > 0) {
    return { ok: false, error: "Já existe um usuário com este e-mail." };
  }

  // Usuário e filiação nascem juntos (mesma transação). `users`, `accounts`
  // e `organization_members` são globais: acesso de sistema.
  const user = await systemDb.transaction(async (tx) => {
    const [created] = await tx
      .insert(users)
      .values({
        email,
        name: params.name.trim(),
        emailVerified: params.emailVerified ?? false,
        isAdmin: params.isAdmin ?? false,
        isActive: true,
      })
      .returning();
    await addMembership(tx, {
      userId: created.id,
      organizationId: params.organizationId,
      isAdmin: created.isAdmin,
      isActive: created.isActive,
    });
    return created;
  });

  // Hash de senha via contexto do Better Auth (mesmo algoritmo do login).
  const ctx = await auth.$context;
  const hashed = await ctx.password.hash(params.password);

  await systemDb.insert(accounts).values({
    userId: user.id,
    accountId: user.id,
    providerId: "credential",
    password: hashed,
  });

  return { ok: true, userId: user.id };
}

// ---------------------------------------------------------------------------
// Administração de colaboradores (Admin → Usuários)
//
// `users` é global (Better Auth), então o RLS não protege estas escritas: a
// trava é a filiação. Um admin só mexe em quem é membro da SUA organização.
// ---------------------------------------------------------------------------

/** O usuário é membro da organização? */
export async function isMemberOf(organizationId: string, userId: string): Promise<boolean> {
  const [row] = await systemDb
    .select({ userId: organizationMembers.userId })
    .from(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.userId, userId),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * O admin da organização pode alterar a conta (global) deste usuário?
 * Só se ele for membro da organização e de NENHUMA outra: `users.is_active`
 * e `users.is_admin` ainda valem para todas as filiações (até a 2e).
 */
export async function memberStatus(
  organizationId: string,
  userId: string,
): Promise<"ok" | "nao_membro" | "outra_org"> {
  const rows = await systemDb
    .select({ organizationId: organizationMembers.organizationId })
    .from(organizationMembers)
    .where(eq(organizationMembers.userId, userId));
  if (!rows.some((r) => r.organizationId === organizationId)) return "nao_membro";
  return rows.length > 1 ? "outra_org" : "ok";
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

/** Ativa/desativa um colaborador da organização (espelha na filiação). */
export async function setMemberActive(
  organizationId: string,
  userId: string,
  isActive: boolean,
): Promise<"ok" | "nao_membro" | "outra_org"> {
  const status = await memberStatus(organizationId, userId);
  if (status !== "ok") return status;
  await systemDb.transaction(async (tx) => {
    await tx.update(users).set({ isActive }).where(eq(users.id, userId));
    await mirrorUserFlags(userId, tx);
  });
  return "ok";
}

/**
 * Exclui um colaborador da organização (conta, sessões e cargos). Recusa se
 * ele não for membro, se pertencer também a outra organização (a conta é
 * global) ou se for o último administrador ativo da organização.
 */
export async function deleteMember(
  organizationId: string,
  userId: string,
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const memberships = await systemDb
    .select({ organizationId: organizationMembers.organizationId })
    .from(organizationMembers)
    .where(eq(organizationMembers.userId, userId));
  if (!memberships.some((m) => m.organizationId === organizationId)) {
    return { ok: false, error: "Colaborador não encontrado." };
  }
  if (memberships.length > 1) {
    return { ok: false, error: "Este colaborador também pertence a outra organização; não pode ser excluído daqui." };
  }

  const [target] = await systemDb
    .select({ id: users.id, name: users.name, isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!target) return { ok: false, error: "Colaborador não encontrado." };

  // Nunca deixar a organização sem nenhum administrador ativo.
  if (target.isAdmin) {
    const others = await systemDb
      .select({ id: users.id })
      .from(users)
      .innerJoin(organizationMembers, eq(organizationMembers.userId, users.id))
      .where(
        and(
          eq(organizationMembers.organizationId, organizationId),
          eq(users.isAdmin, true),
          eq(users.isActive, true),
          ne(users.id, userId),
        ),
      )
      .limit(1);
    if (others.length === 0) {
      return { ok: false, error: "Este é o único administrador ativo; não pode ser excluído." };
    }
  }

  // Tarefas dele ficam sem responsável (FK set null); a UI avisa antes.
  await systemDb.delete(users).where(eq(users.id, userId));
  return { ok: true, name: target.name };
}
