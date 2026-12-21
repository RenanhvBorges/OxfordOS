import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { log } from "../log";

/** Transação do Drizzle usada dentro de `withTenant`. */
export type TenantTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Marca "estou dentro de um withTenant" para detectar aninhamento. */
const insideTenantTx = new AsyncLocalStorage<true>();

/**
 * Modo estrito (testes ou TENANT_STRICT=true): erros de uso de tenant viram
 * exceção. Em produção, durante a transição (até a 2c), viram aviso no log
 * para a Oxford não parar.
 */
export function tenantStrict(): boolean {
  return process.env.TENANT_STRICT === "true";
}

/**
 * Executa `fn` numa transação marcada com a organização (`app.org_id`).
 *
 * Por quê: o isolamento entre agências vai ser garantido pelo próprio banco
 * (RLS, sub-PR 2c), que lê `app.org_id` em cada consulta. `set_config(..., true)`
 * vale só até o fim da transação — exigência do pooler do Neon (PgBouncer em
 * modo transação), onde um `SET` de sessão vazaria para outra requisição.
 *
 * Enquanto o RLS não estiver ligado (2b), a marcação não muda nada: o
 * comportamento da Oxford é idêntico. Mantenha a transação curta: nunca
 * chame API externa (Meta, Google, IA) dentro de `fn`, nem outra função que
 * abra `withTenant` (use o `tx` recebido) — cada uma prenderia mais uma
 * conexão do pool.
 */
export async function withTenant<T>(
  organizationId: string,
  fn: (tx: TenantTx) => Promise<T>,
  opts: {
    /**
     * Transação independente DE PROPÓSITO, aberta dentro de outra (outra conexão,
     * commit próprio). Único uso: o log de intenção dos agentes, que precisa ficar
     * gravado mesmo se a transação de fora cair (actions/executor.ts).
     */
    independent?: boolean;
  } = {},
): Promise<T> {
  if (!UUID.test(organizationId)) {
    throw new Error("withTenant: organização inválida.");
  }
  if (insideTenantTx.getStore() && !opts.independent) {
    if (tenantStrict()) throw new Error("withTenant aninhado: use o tx recebido.");
    log.warn("withTenant aninhado (usa outra conexão do pool)");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.org_id', ${organizationId}, true)`);
    return insideTenantTx.run(true, () => fn(tx));
  });
}
