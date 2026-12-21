import "dotenv/config";
import { db } from "./index";
import { roles, userRoles, OXFORD_ORG_ID } from "./schema";
import { createCredentialUser } from "../lib/users";
import { and, eq } from "drizzle-orm";

/**
 * Cria o PRIMEIRO admin do sistema (bootstrap), já que colaboradores só
 * entram por convite — e não há admin para emitir o primeiro convite.
 *
 * Uso:
 *   npm run db:bootstrap-admin -- "Nome" email@oxford.com senha123
 *
 * Idempotente: se o e-mail já existir, não faz nada.
 */
async function main() {
  const [name, email, password] = process.argv.slice(2);
  if (!name || !email || !password) {
    console.error(
      'Uso: npm run db:bootstrap-admin -- "Nome Completo" email@oxford.com senhaForte',
    );
    process.exit(1);
  }

  const created = await createCredentialUser({
    name,
    email,
    password,
    emailVerified: true,
    isAdmin: true,
  });

  if (!created.ok) {
    console.error(`❌ ${created.error}`);
    process.exit(1);
  }

  // Atribui o cargo de CEO ao primeiro admin.
  // O primeiro admin é da Oxford (a filiação criada por createCredentialUser
  // também é); desde a 2e, gravar sem organização falha.
  const [ceo] = await db
    .select()
    .from(roles)
    .where(and(eq(roles.organizationId, OXFORD_ORG_ID), eq(roles.key, "ceo")))
    .limit(1);
  if (ceo) {
    await db
      .insert(userRoles)
      .values({ organizationId: OXFORD_ORG_ID, userId: created.userId, roleId: ceo.id })
      .onConflictDoNothing();
  }

  console.log(`✓ Admin criado: ${email} (cargo CEO, is_admin=true)`);
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Bootstrap falhou:", err);
  process.exit(1);
});
