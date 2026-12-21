import { db } from "@/db";
import { users, accounts } from "@/db/schema";
import { auth } from "./auth";
import { eq } from "drizzle-orm";
import { addMembership } from "./org-members";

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
}): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const email = params.email.toLowerCase().trim();

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing.length > 0) {
    return { ok: false, error: "Já existe um usuário com este e-mail." };
  }

  // Usuário e filiação nascem juntos (mesma transação).
  const user = await db.transaction(async (tx) => {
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
      isAdmin: created.isAdmin,
      isActive: created.isActive,
    });
    return created;
  });

  // Hash de senha via contexto do Better Auth (mesmo algoritmo do login).
  const ctx = await auth.$context;
  const hashed = await ctx.password.hash(params.password);

  await db.insert(accounts).values({
    userId: user.id,
    accountId: user.id,
    providerId: "credential",
    password: hashed,
  });

  return { ok: true, userId: user.id };
}
