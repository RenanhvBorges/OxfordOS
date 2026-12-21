import { asc, eq, inArray, sql } from "drizzle-orm";
import { OXFORD_ORG_ID, organizationMembers, organizations, users } from "@/db/schema";
import { systemDb } from "./db/system";
import { log } from "./log";

type Exec = Pick<typeof systemDb, "insert" | "update" | "select">;

/**
 * Filiação usuário × organização.
 *
 * Transição (2b): `users.is_admin` / `users.is_active` continuam sendo a fonte
 * de verdade das permissões. `organization_members` é mantida em espelho
 * (escrita dupla + autocorreção no login) para que, quando a leitura trocar
 * de fonte, os valores já estejam certos — um desativado não volta ativo.
 */

/** Cria a filiação do usuário recém-criado. Padrão: Oxford (única org até a 2e). */
export async function addMembership(
  exec: Exec,
  params: { userId: string; organizationId?: string; isAdmin: boolean; isActive: boolean },
) {
  await exec
    .insert(organizationMembers)
    .values({
      organizationId: params.organizationId ?? OXFORD_ORG_ID,
      userId: params.userId,
      isAdmin: params.isAdmin,
      isActive: params.isActive,
    })
    .onConflictDoNothing();
}

/**
 * Copia is_admin/is_active de `users` para todas as filiações do usuário.
 * Correto enquanto cada colaborador tem uma só organização. Antes de existir
 * a 2ª agência (2e), admin/ativo passam a ser por filiação e isto é revisto.
 */
export async function mirrorUserFlags(userId: string, exec: Exec = systemDb) {
  await exec
    .update(organizationMembers)
    .set({
      isAdmin: sql`(select ${users.isAdmin} from ${users} where ${users.id} = ${userId})`,
      isActive: sql`(select ${users.isActive} from ${users} where ${users.id} = ${userId})`,
    })
    .where(eq(organizationMembers.userId, userId));
}

/**
 * Organização do usuário. Hoje cada colaborador pertence a uma só (a Oxford);
 * a escolha entre várias organizações chega com o cadastro de agências.
 *
 * Autocorreção: se a filiação faltar (usuário criado entre os deploys da 2a e
 * da 2b) ou estiver diferente de `users`, corrige aqui.
 */
export async function resolveMembership(user: {
  id: string;
  isAdmin: boolean;
  isActive: boolean;
}): Promise<string> {
  const rows = await systemDb
    .select({
      organizationId: organizationMembers.organizationId,
      isAdmin: organizationMembers.isAdmin,
      isActive: organizationMembers.isActive,
    })
    .from(organizationMembers)
    .where(eq(organizationMembers.userId, user.id))
    .orderBy(asc(organizationMembers.createdAt));

  if (rows.length === 0) {
    await addMembership(systemDb, { userId: user.id, isAdmin: user.isAdmin, isActive: user.isActive });
    log.warn("filiação ausente recriada (Oxford)", { userId: user.id });
    return OXFORD_ORG_ID;
  }

  const [first] = rows;
  if (first.isAdmin !== user.isAdmin || first.isActive !== user.isActive) {
    // Copia de `users` no próprio UPDATE (não do valor lido antes), para não
    // regravar um valor velho se um admin mudar o usuário neste meio-tempo.
    await mirrorUserFlags(user.id);
  }
  return first.organizationId;
}

/**
 * Organizações em operação (trial ou ativa), para rotinas que percorrem todas
 * (recorrência, crons). Cada uma roda depois em `withTenant(orgId, …)`.
 */
export async function listOperatingOrgIds(): Promise<string[]> {
  const rows = await systemDb
    .select({ id: organizations.id })
    .from(organizations)
    .where(inArray(organizations.status, ["trial", "ativa"]))
    .orderBy(asc(organizations.createdAt));
  return rows.map((r) => r.id);
}
