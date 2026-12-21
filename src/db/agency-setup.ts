import "dotenv/config";
import { parseArgs } from "node:util";
import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { eq } from "drizzle-orm";
import { db } from "./index";
import { agencySettings, roles, userRoles, users } from "./schema";
import { seedRolesAndPermissions } from "./seed-core";
import { createCredentialUser } from "../lib/users";

/**
 * Implanta (ou revisa) o banco de UMA agência. Modelo: cada agência tem a
 * própria hospedagem (projeto na Vercel) e o próprio banco (projeto Neon).
 *
 * Uso (com o .env apontando para o banco da agência):
 *   npm run agency:setup -- --agencia "Agência X" \
 *     --admin-nome "Fulana" --admin-email fulana@agenciax.com
 *
 * Passos (todos idempotentes, pode rodar de novo sem estragar nada):
 *   1. aplica as migrações;
 *   2. semeia cargos e permissões padrão (sem sobrescrever customizações);
 *   3. grava o nome da agência;
 *   4. cria o primeiro admin, se ainda não houver nenhum admin. A senha é
 *      gerada aqui e mostrada UMA vez (não passa pela linha de comando nem
 *      fica no histórico do terminal). A pessoa troca no primeiro acesso.
 */
async function main() {
  const { values } = parseArgs({
    options: {
      agencia: { type: "string" },
      "admin-nome": { type: "string" },
      "admin-email": { type: "string" },
    },
  });
  const agencyName = values.agencia?.trim();
  const adminName = values["admin-nome"]?.trim();
  const adminEmail = values["admin-email"]?.trim().toLowerCase();
  if (!agencyName) {
    fail('Informe --agencia "Nome da Agência" (e, na primeira vez, --admin-nome e --admin-email).');
  }

  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) fail("DATABASE_URL ausente: configure o .env com o banco da agência.");
  console.log(`\n🏢 Implantação: ${agencyName}`);
  console.log(`   Banco: ${redact(url)}\n`);

  // 1) Migrações (conexão direta, fora do pooler).
  const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder: "src/db/migrations" });
  } finally {
    await client.end();
  }
  console.log("✓ Migrações aplicadas");

  // 2) Cargos e permissões padrão.
  await seedRolesAndPermissions(() => {});
  console.log("✓ Cargos e permissões padrão garantidos");

  // 3) Nome da agência.
  await db
    .insert(agencySettings)
    .values({ id: 1, name: agencyName })
    .onConflictDoUpdate({
      target: agencySettings.id,
      set: { name: agencyName, updatedAt: new Date() },
    });
  console.log(`✓ Agência: ${agencyName}`);

  // 4) Primeiro admin (só se ainda não existir nenhum).
  const [anyAdmin] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.isAdmin, true))
    .limit(1);
  if (anyAdmin) {
    console.log(`✓ Já existe admin (${anyAdmin.email}) — nenhum usuário criado`);
  } else {
    if (!adminName || !adminEmail || !adminEmail.includes("@")) {
      fail("Não há admin ainda: informe --admin-nome e --admin-email.");
    }
    const password = randomBytes(12).toString("base64url");
    const created = await createCredentialUser({
      name: adminName,
      email: adminEmail,
      password,
      emailVerified: true,
      isAdmin: true,
    });
    if (!created.ok) fail(created.error);

    const [ceo] = await db.select().from(roles).where(eq(roles.key, "ceo")).limit(1);
    if (ceo) {
      await db
        .insert(userRoles)
        .values({ userId: created.userId, roleId: ceo.id })
        .onConflictDoNothing();
    }
    console.log(`✓ Admin criado: ${adminEmail} (cargo CEO)`);
    console.log("\n   Senha provisória (mostrada só agora — entregue por canal seguro):");
    console.log(`   ${password}\n`);
  }

  console.log("🏁 Implantação concluída.\n");
  process.exit(0);
}

function fail(message: string): never {
  console.error(`❌ ${message}`);
  process.exit(1);
}

/** Mostra host/banco sem usuário e senha. */
function redact(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}${u.pathname}`;
  } catch {
    return "(URL inválida)";
  }
}

main().catch((err) => {
  console.error("❌ Implantação falhou:", err);
  process.exit(1);
});
