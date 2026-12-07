import { sql, eq } from "drizzle-orm";
import { db } from "./index";
import { permissions, roles, rolePermissions } from "./schema";
import {
  PERMISSIONS,
  ROLES,
  permissionModule,
  defaultPermissionsFor,
  type PermissionKey,
} from "../lib/rbac";

/**
 * Seed idempotente do catálogo de permissões e dos cargos padrão. Usado pelo
 * `npm run db:seed` e pelo `npm run agency:setup` (implantação de agência).
 * - Insere/atualiza o catálogo de permissões.
 * - Insere/atualiza os cargos do organograma.
 * - Aplica as permissões PADRÃO só em cargos recém-criados, sem apagar
 *   customizações feitas pelo Admin em cargos já existentes.
 */
export async function seedRolesAndPermissions(log: (msg: string) => void = console.log) {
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
  log(`✓ ${permRows.length} permissões no catálogo`);

  const allPerms = await db.select().from(permissions);
  const permIdByKey = new Map(allPerms.map((p) => [p.key, p.id]));

  // 2) Cargos + atribuições padrão
  let created = 0;
  for (const roleDef of ROLES) {
    const existing = await db
      .select()
      .from(roles)
      .where(eq(roles.key, roleDef.key))
      .limit(1);

    let roleId: string;
    let isNew = false;

    if (existing.length === 0) {
      const [inserted] = await db
        .insert(roles)
        .values({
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
        .where(eq(roles.id, roleId));
    }

    // Só semeia permissões padrão em cargos recém-criados,
    // preservando customizações do Admin em cargos existentes.
    if (isNew) {
      const perms = defaultPermissionsFor(roleDef);
      const links = perms
        .map((k: PermissionKey) => permIdByKey.get(k))
        .filter((id): id is string => Boolean(id))
        .map((permissionId) => ({ roleId, permissionId }));

      if (links.length > 0) {
        await db
          .insert(rolePermissions)
          .values(links)
          .onConflictDoNothing();
      }
      log(`  + cargo "${roleDef.name}" (${perms.length} permissões)`);
    }
  }

  log(
    `\n✓ ${ROLES.length} cargos garantidos (${created} criados nesta execução)`,
  );
}

// Helper para referenciar EXCLUDED em onConflictDoUpdate.
function sqlExcluded(column: string) {
  return sql.raw(`excluded.${column}`);
}
