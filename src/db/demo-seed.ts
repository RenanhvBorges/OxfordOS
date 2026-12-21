import "dotenv/config";
import { db } from "./index";
import { users, roles, userRoles, clients, tasks, OXFORD_ORG_ID } from "./schema";
import { createCredentialUser } from "../lib/users";
import { and, eq } from "drizzle-orm";

// Dados de demonstração da Oxford; desde a 2e, gravar sem organização falha.
const ORG = OXFORD_ORG_ID;

/**
 * Semeia dados de demonstração para exercitar as fases (tarefas, Head, escopo).
 * Idempotente: pula usuários/clientes que já existem.
 *
 *   npm run db:demo
 */
async function ensureUser(
  name: string,
  email: string,
  roleKeys: string[],
): Promise<string> {
  const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  let userId: string;
  if (existing) {
    userId = existing.id;
  } else {
    const created = await createCredentialUser({
      name,
      email,
      password: "demo1234",
      emailVerified: true,
    });
    if (!created.ok) throw new Error(created.error);
    userId = created.userId;
  }
  // Garante cargos
  for (const key of roleKeys) {
    const [role] = await db
      .select()
      .from(roles)
      .where(and(eq(roles.organizationId, ORG), eq(roles.key, key)))
      .limit(1);
    if (role) {
      await db
        .insert(userRoles)
        .values({ organizationId: ORG, userId, roleId: role.id })
        .onConflictDoNothing();
    }
  }
  return userId;
}

async function main() {
  console.log("🌱 Demo seed\n");

  const pmId = await ensureUser("Marina PM", "pm@oxford.com", ["pm"]);
  const designerId = await ensureUser("Diego Designer", "designer@oxford.com", [
    "designer",
  ]);
  await ensureUser("Helena Head", "head@oxford.com", [
    "head_design",
  ]);
  const trafegoId = await ensureUser(
    "Tiago Tráfego",
    "trafego@oxford.com",
    ["gestor_trafego"],
  );
  console.log("✓ Usuários demo garantidos (senha: demo1234)");

  // Cliente
  let [client] = await db
    .select()
    .from(clients)
    .where(and(eq(clients.organizationId, ORG), eq(clients.name, "Bella Pele")))
    .limit(1);
  if (!client) {
    [client] = await db
      .insert(clients)
      .values({
        organizationId: ORG,
        name: "Bella Pele",
        company: "Bella Pele Skincare",
        contactName: "Ana",
        contactEmail: "ana@bellapele.com",
        pmId,
      })
      .returning();
  }
  console.log("✓ Cliente 'Bella Pele'");

  // Tarefas de design (para SOS e auditoria)
  const existingTasks = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.organizationId, ORG), eq(tasks.clientId, client.id)));
  if (existingTasks.length === 0) {
    const demoTasks: Omit<typeof tasks.$inferInsert, "organizationId">[] = [
      {
        title: "3 criativos estáticos — campanha de inverno",
        description: "Peças para feed e stories",
        objective: "Aumentar CTR da campanha de captação",
        assigneeId: designerId,
        createdBy: pmId,
        clientId: client.id,
        area: "design",
        status: "em_execucao",
        requiresClientApproval: true,
        dueDate: new Date(Date.now() + 3 * 864e5),
      },
      {
        title: "Banner de topo do site",
        assigneeId: designerId,
        createdBy: pmId,
        clientId: client.id,
        area: "design",
        status: "concluida",
        completedAt: new Date(),
        dueDate: new Date(Date.now() - 2 * 864e5),
      },
      {
        title: "Estruturar campanha de tráfego — Meta",
        assigneeId: trafegoId,
        createdBy: pmId,
        clientId: client.id,
        area: "trafego",
        status: "a_fazer",
        dueDate: new Date(Date.now() + 1 * 864e5),
      },
    ];
    await db.insert(tasks).values(demoTasks.map((t) => ({ ...t, organizationId: ORG })));
    console.log("✓ Tarefas demo criadas");
  } else {
    console.log("• Tarefas do cliente já existem — mantidas");
  }

  console.log("\n🌱 Demo seed concluído.");
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Demo seed falhou:", err);
  process.exit(1);
});
