import "server-only";
import { clientIntegrations } from "@/db/schema";
import { and, eq, ne } from "drizzle-orm";
import { encrypt } from "@/lib/crypto";
import { clearSnapshots } from "@/lib/metrics-service";
import { systemDb } from "@/lib/db/system";
import { withTenant } from "@/lib/db/tenant";

/**
 * Lojas Shopify conectadas aos clientes.
 *
 * Multi-tenant: a loja é identificada pelo domínio, que chega sem organização
 * (OAuth e webhooks da Shopify). Por isso a BUSCA por domínio é de sistema
 * (`systemDb`); toda escrita roda depois em `withTenant` com a organização da
 * linha encontrada (ou do colaborador que conectou).
 */

/** Integrações Shopify com este domínio, em qualquer organização. */
async function rowsByShop(shop: string) {
  return systemDb
    .select({ id: clientIntegrations.id, organizationId: clientIntegrations.organizationId })
    .from(clientIntegrations)
    .where(
      and(
        eq(clientIntegrations.platform, "shopify"),
        eq(clientIntegrations.externalAccountId, shop),
      ),
    );
}

/**
 * Loja já conectada a OUTRO cliente do OxfordOS (null se livre). Global de
 * propósito: uma loja só pode estar em um cliente do sistema (o app da
 * Shopify é um só). Até a Fase 5 o app é só da Oxford (ver ads/credentials).
 */
export async function findShopOwner(shop: string, exceptClientId: string) {
  const [row] = await systemDb
    .select({ clientId: clientIntegrations.clientId })
    .from(clientIntegrations)
    .where(
      and(
        eq(clientIntegrations.platform, "shopify"),
        eq(clientIntegrations.externalAccountId, shop),
        ne(clientIntegrations.clientId, exceptClientId),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Cria/atualiza a integração Shopify do cliente com o token (cifrado). */
export async function saveShopifyStore(params: {
  /** Organização do colaborador que conectou (a sincronização filtra por ela). */
  organizationId: string;
  clientId: string;
  shop: string;
  accessToken: string;
}): Promise<string> {
  const orgId = params.organizationId;
  const values = {
    externalAccountId: params.shop,
    credentialCipher: encrypt(params.accessToken),
    status: "ativa",
    lastError: null,
    updatedAt: new Date(),
  };

  const res = await withTenant(orgId, async (tx) => {
    const [existing] = await tx
      .select({ id: clientIntegrations.id, externalAccountId: clientIntegrations.externalAccountId })
      .from(clientIntegrations)
      .where(
        and(
          eq(clientIntegrations.organizationId, orgId),
          eq(clientIntegrations.clientId, params.clientId),
          eq(clientIntegrations.platform, "shopify"),
        ),
      )
      .limit(1);

    if (existing) {
      await tx
        .update(clientIntegrations)
        .set(values)
        .where(and(eq(clientIntegrations.id, existing.id), eq(clientIntegrations.organizationId, orgId)));
      return { id: existing.id, shopChanged: existing.externalAccountId !== params.shop };
    }
    const [created] = await tx
      .insert(clientIntegrations)
      .values({
        organizationId: orgId,
        clientId: params.clientId,
        platform: "shopify",
        ...values,
      })
      .returning({ id: clientIntegrations.id });
    return { id: created.id, shopChanged: false };
  });

  // Trocou de loja: os números antigos são de outra loja, descarta.
  if (res.shopChanged) await clearSnapshots(orgId, res.id);
  return res.id;
}

/** App desinstalado na loja: o token deixa de valer. Mantém o histórico coletado. */
export async function markShopUninstalled(shop: string) {
  for (const r of await rowsByShop(shop)) {
    await withTenant(r.organizationId, (tx) =>
      tx
        .update(clientIntegrations)
        .set({
          credentialCipher: null,
          status: "erro",
          lastError: "O app foi desinstalado na loja Shopify — reconecte a loja.",
          updatedAt: new Date(),
        })
        .where(and(eq(clientIntegrations.id, r.id), eq(clientIntegrations.organizationId, r.organizationId))),
    );
  }
}

/** shop/redact (48h após a desinstalação): apaga tudo o que temos da loja. */
export async function redactShop(shop: string) {
  for (const r of await rowsByShop(shop)) {
    // Os snapshots saem junto (FK com ON DELETE CASCADE).
    await withTenant(r.organizationId, (tx) =>
      tx
        .delete(clientIntegrations)
        .where(and(eq(clientIntegrations.id, r.id), eq(clientIntegrations.organizationId, r.organizationId))),
    );
  }
}
