import { db, type DbExecutor } from "@/db";
import { users, accounts } from "@/db/schema";
import { auth } from "./auth";
import { eq } from "drizzle-orm";

/**
 * Cria uma conta de colaborador com e-mail/senha diretamente (usuário +
 * account de credencial), usando o hasher do próprio Better Auth.
 *
 * Isto é usado tanto pelo aceite de convite quanto pelo bootstrap do primeiro
 * admin, e não depende do endpoint público de sign-up (que fica desabilitado —
 * colaboradores só entram por convite).
 *
 * Aceita uma transação (`tx`) para que o chamador possa desfazer tudo se um
 * passo seguinte falhar (ex: aceite de convite).
 */
export async function createCredentialUser(params: {
  email: string;
  name: string;
  password: string;
  emailVerified?: boolean;
  isAdmin?: boolean;
}, tx: DbExecutor = db): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const email = params.email.toLowerCase().trim();

  // Hash antes de abrir escrita: é a parte lenta (scrypt) e não toca o banco.
  const ctx = await auth.$context;
  const hashed = await ctx.password.hash(params.password);

  const existing = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing.length > 0) {
    return { ok: false, error: "Já existe um usuário com este e-mail." };
  }

  const [user] = await tx
    .insert(users)
    .values({
      email,
      name: params.name.trim(),
      emailVerified: params.emailVerified ?? false,
      isAdmin: params.isAdmin ?? false,
      isActive: true,
    })
    .returning();

  await tx.insert(accounts).values({
    userId: user.id,
    accountId: user.id,
    providerId: "credential",
    password: hashed,
  });

  return { ok: true, userId: user.id };
}
