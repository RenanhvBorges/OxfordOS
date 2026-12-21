import { AsyncLocalStorage } from "node:async_hooks";
import { OXFORD_ORG_ID } from "@/db/schema";
import { getCurrentUser } from "./session";
import { hasOtherOrganizations } from "./org-members";
import { tenantStrict, withTenant, type TenantTx } from "./db/tenant";
import { log } from "./log";

/**
 * De qual organização é a operação em curso?
 *
 * 1. Rotinas sem requisição (crons, agentes) declaram a organização com
 *    `runAsOrg(orgId, fn)`.
 * 2. Dentro de uma requisição do Modo Interno, vale a organização do usuário
 *    logado.
 * 3. Sem nenhum dos dois: erro em modo estrito (testes, ou `TENANT_STRICT=true`)
 *    e sempre que existir outra organização além da Oxford (2f): presumir a
 *    Oxford misturaria dados de agências. Só enquanto ela for a única vale o
 *    legado: aviso no log e Oxford, para ela não parar por um caminho ainda
 *    não migrado. Aviso zerado nos logs → ligar `TENANT_STRICT=true`.
 *
 * Funções que já recebem o usuário devem preferir
 * `withTenant(user.organizationId, …)`: é explícito e não depende de contexto.
 *
 * Portal do cliente: NÃO use `tenantDb`. Passe `client.organizationId`
 * (de `getCurrentClient`) para `withTenant` — senão, com um colaborador logado
 * no mesmo navegador, valeria a organização dele.
 */
const jobOrg = new AsyncLocalStorage<string>();

export function runAsOrg<T>(organizationId: string, fn: () => Promise<T>): Promise<T> {
  return jobOrg.run(organizationId, fn);
}

export async function currentOrgId(): Promise<string> {
  const fromJob = jobOrg.getStore();
  if (fromJob) return fromJob;

  let fromUser: string | undefined;
  try {
    fromUser = (await getCurrentUser())?.organizationId;
  } catch {
    // Fora de uma requisição (headers() indisponível): sem usuário.
  }
  if (fromUser) return fromUser;

  if (tenantStrict() || (await hasOtherOrganizations())) {
    throw new Error("Operação sem organização definida.");
  }
  log.warn("operação sem organização no contexto; usando Oxford (legado)");
  return OXFORD_ORG_ID;
}

/**
 * `withTenant` com a organização do contexto atual. O callback recebe também
 * o id da organização, para inserts gravarem `organizationId` explícito.
 */
export async function tenantDb<T>(
  fn: (tx: TenantTx, organizationId: string) => Promise<T>,
): Promise<T> {
  const organizationId = await currentOrgId();
  return withTenant(organizationId, (tx) => fn(tx, organizationId));
}
