import type { CurrentUser } from "@/lib/session";

/** Usuário de teste: ativo, sem cargos nem permissões, salvo o que for passado. */
export function makeUser(over: Partial<Omit<CurrentUser, "permissions">> & { permissions?: string[] } = {}): CurrentUser {
  const { permissions = [], ...rest } = over;
  return {
    id: "00000000-0000-0000-0000-000000000001",
    name: "Teste",
    email: "teste@example.test",
    isAdmin: false,
    isActive: true,
    roleKeys: [],
    ...rest,
    organizationId: rest.organizationId ?? "00000000-0000-0000-0000-000000000001",
    permissions: new Set(permissions),
  };
}
