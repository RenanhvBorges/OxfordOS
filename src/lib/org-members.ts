import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { OXFORD_ORG_ID, organizationMembers, organizations, users } from "@/db/schema";
import { systemDb } from "./db/system";

/** Conexão ou transação (`systemDb` ou o `tx` de `withTenant`): estas tabelas são globais. */
export type Exec = Pick<typeof systemDb, "insert" | "update" | "select" | "delete">;

/**
 * Filiação usuário × organização.
 *
 * Desde a 2f, `organization_members` é a fonte de verdade de admin e ativo:
 * cada agência decide sobre os próprios colaboradores. `users.is_admin` e
 * `users.is_active` viram cópia de compatibilidade (`syncLegacyFlags`).
 */

export interface Member {
  id: string;
  name: string;
  email: string;
  organizationId: string;
  isAdmin: boolean;
  isActive: boolean;
}

/**
 * O usuário e a filiação que vale para ele, ou null se não existir ou não for
 * membro. Sem filiação não há acesso: nada é criado aqui (até a 2e, a filiação
 * ausente era recriada na Oxford, o que com várias agências daria acesso à
 * errada).
 *
 * Sem `organizationId`: a primeira filiação ativa (a mais antiga); se nenhuma
 * estiver ativa, devolve a inativa e quem chama barra pelo `isActive`. Com
 * `organizationId`: só a filiação naquela organização.
 */
export async function findMember(userId: string, organizationId?: string): Promise<Member | null> {
  const [row] = await systemDb
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      organizationId: organizationMembers.organizationId,
      isAdmin: organizationMembers.isAdmin,
      isActive: organizationMembers.isActive,
    })
    .from(users)
    .innerJoin(organizationMembers, eq(organizationMembers.userId, users.id))
    .where(
      and(
        eq(users.id, userId),
        organizationId ? eq(organizationMembers.organizationId, organizationId) : undefined,
      ),
    )
    .orderBy(
      desc(organizationMembers.isActive),
      asc(organizationMembers.createdAt),
      asc(organizationMembers.organizationId),
    )
    .limit(1);
  return row ?? null;
}

/** Cria a filiação do usuário recém-criado. */
export async function addMembership(
  exec: Exec,
  params: { userId: string; organizationId: string; isAdmin: boolean },
) {
  await exec.insert(organizationMembers).values(params).onConflictDoNothing();
}

/**
 * Trava a organização para mudanças de equipe (ativar, trocar cargos, excluir)
 * até o fim da transação. Sem isso, dois admins que se desativam ao mesmo
 * tempo passariam os dois pela checagem de "último admin".
 *
 * `FOR NO KEY UPDATE` na linha da organização: uma trava só (sem ordem a
 * respeitar, sem deadlock) e que não bloqueia os inserts do app, cuja FK pega
 * `FOR KEY SHARE` nesta mesma linha (um `FOR UPDATE` bloquearia).
 */
export async function lockTeam(exec: Exec, organizationId: string) {
  await exec
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .for("no key update");
}

/** Filiação do usuário na organização, lida na transação de quem vai alterá-la. */
export async function membershipIn(exec: Exec, organizationId: string, userId: string) {
  const [row] = await exec
    .select({ isAdmin: organizationMembers.isAdmin, isActive: organizationMembers.isActive })
    .from(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.userId, userId),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Existe outro administrador ativo na organização além deste? (chame depois de `lockTeam`) */
export async function hasOtherActiveAdmin(
  exec: Exec,
  organizationId: string,
  userId: string,
): Promise<boolean> {
  const [row] = await exec
    .select({ userId: organizationMembers.userId })
    .from(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.isAdmin, true),
        eq(organizationMembers.isActive, true),
        ne(organizationMembers.userId, userId),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** Altera admin/ativo da filiação e atualiza a cópia de compatibilidade em `users`. */
export async function updateMembership(
  exec: Exec,
  organizationId: string,
  userId: string,
  values: { isAdmin?: boolean; isActive?: boolean },
) {
  await exec
    .update(organizationMembers)
    .set(values)
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.userId, userId),
      ),
    );
  await syncLegacyFlags(exec, userId);
}

/**
 * Copia admin/ativo da filiação para `users`, que o código até a 2e lê: num
 * rollback, quem foi desativado continua desativado. Com mais de uma
 * organização vale o mais restrito (admin/ativo em TODAS), para o rollback
 * nunca dar acesso a mais. Sai com as colunas, na Fase 7.
 */
async function syncLegacyFlags(exec: Exec, userId: string) {
  const all = (column: "is_admin" | "is_active") =>
    sql`(select coalesce(bool_and(om.${sql.identifier(column)}), false)
         from ${organizationMembers} om where om.user_id = ${userId})`;
  await exec
    .update(users)
    .set({ isAdmin: all("is_admin"), isActive: all("is_active") })
    .where(eq(users.id, userId));
}

/** Existe alguma organização além da Oxford? */
export async function hasOtherOrganizations(): Promise<boolean> {
  const [row] = await systemDb
    .select({ id: organizations.id })
    .from(organizations)
    .where(ne(organizations.id, OXFORD_ORG_ID))
    .limit(1);
  return Boolean(row);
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
