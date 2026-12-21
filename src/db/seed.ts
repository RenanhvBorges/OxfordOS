import "dotenv/config";
import { db } from "./index";
import { permissions, roles, rolePermissions, OXFORD_ORG_ID } from "./schema";
import {
  PERMISSIONS,
  ROLES,
  permissionModule,
  defaultPermissionsFor,
  type PermissionKey,
} from "../lib/rbac";
import { and, eq } from "drizzle-orm";

// Os cargos e suas permissões são da organização. Este seed é o da Oxford;
// desde a 2e, gravar sem organização falha (não cai mais na Oxford sozinho).
const ORG = OXFORD_ORG_ID;

/**
 * Seed idempotente: pode rodar quantas vezes for preciso.
 * - Insere/atualiza o catálogo de permissões.
 * - Insere/atualiza os cargos do organograma.
 * - Reaplica as atribuições PADRÃO de permissão por cargo, sem apagar
 *   customizações feitas pelo Admin em cargos já existentes.
 *
 * Nota: para não sobrescrever o trabalho do Admin, as permissões padrão só
 * são aplicadas a um cargo na primeira vez que ele é criado. Rodar de novo
 * só cria o que falta (novas permissões/cargos do catálogo).
 */
async function main() {
  console.log("🌱 Seed OxfordOS — iniciando\n");

  // 1) Permissões (upsert por chave)
  const permRows = Object.entries(PERMISSIONS).map(([key, description]) => ({
    key,
    module: permissionModule(key),
    description,
  }));
  await db
    .insert(permissions)
    .values(permRows)
    .onConflictDoUpdate({
      target: permissions.key,
      set: {
        description: sqlExcluded("description"),
        module: sqlExcluded("module"),
      },
    });
  console.log(`✓ ${permRows.length} permissões no catálogo`);

  const allPerms = await db.select().from(permissions);
  const permIdByKey = new Map(allPerms.map((p) => [p.key, p.id]));

  // 2) Cargos + atribuições padrão
  let created = 0;
  for (const roleDef of ROLES) {
    const existing = await db
      .select()
      .from(roles)
      .where(and(eq(roles.organizationId, ORG), eq(roles.key, roleDef.key)))
      .limit(1);

    let roleId: string;
    let isNew = false;

    if (existing.length === 0) {
      const [inserted] = await db
        .insert(roles)
        .values({
          organizationId: ORG,
          key: roleDef.key,
          name: roleDef.name,
          description: roleDef.description,
          sector: roleDef.sector,
          isSystem: true,
          isActive: roleDef.active !== false,
        })
        .returning();
      roleId = inserted.id;
      isNew = true;
      created++;
    } else {
      roleId = existing[0].id;
      // Mantém nome/descrição/setor em dia, sem tocar em permissões.
      await db
        .update(roles)
        .set({
          name: roleDef.name,
          description: roleDef.description,
          sector: roleDef.sector,
          isActive: roleDef.active !== false,
        })
        .where(and(eq(roles.organizationId, ORG), eq(roles.id, roleId)));
    }

    // Só semeia permissões padrão em cargos recém-criados,
    // preservando customizações do Admin em cargos existentes.
    if (isNew) {
      const perms = defaultPermissionsFor(roleDef);
      const links = perms
        .map((k: PermissionKey) => permIdByKey.get(k))
        .filter((id): id is string => Boolean(id))
        .map((permissionId) => ({ organizationId: ORG, roleId, permissionId }));

      if (links.length > 0) {
        await db
          .insert(rolePermissions)
          .values(links)
          .onConflictDoNothing();
      }
      console.log(`  + cargo "${roleDef.name}" (${perms.length} permissões)`);
    }
  }

  console.log(
    `\n✓ ${ROLES.length} cargos garantidos (${created} criados nesta execução)`,
  );
  console.log("\n🌱 Seed concluído.");
  process.exit(0);
}

// Helper para referenciar EXCLUDED em onConflictDoUpdate.
import { sql } from "drizzle-orm";
function sqlExcluded(column: string) {
  return sql.raw(`excluded.${column}`);
}

main().catch((err) => {
  console.error("❌ Seed falhou:", err);
  process.exit(1);
});
