import "server-only";
import { db } from "@/db";
import { clientIntegrations, metricSnapshots } from "@/db/schema";
import { and, eq, ne } from "drizzle-orm";
import { encrypt } from "@/lib/crypto";
import { clearSnapshots } from "@/lib/metrics-service";

/** Loja já conectada a OUTRO cliente do OxfordOS (null se livre). */
export async function findShopOwner(shop: string, exceptClientId: string) {
  const [row] = await db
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
  clientId: string;
  shop: string;
  accessToken: string;
}): Promise<string> {
  const [existing] = await db
    .select()
    .from(clientIntegrations)
    .where(
      and(
        eq(clientIntegrations.clientId, params.clientId),
        eq(clientIntegrations.platform, "shopify"),
      ),
    )
    .limit(1);

  const values = {
    externalAccountId: params.shop,
    credentialCipher: encrypt(params.accessToken),
    status: "ativa",
    lastError: null,
    updatedAt: new Date(),
  };

  if (existing) {
    // Trocou de loja: os números antigos são de outra loja, descarta.
    if (existing.externalAccountId !== params.shop) {
      await clearSnapshots(params.clientId, "shopify");
    }
    await db.update(clientIntegrations).set(values).where(eq(clientIntegrations.id, existing.id));
    return existing.id;
  }
  const [created] = await db
    .insert(clientIntegrations)
    .values({ clientId: params.clientId, platform: "shopify", ...values })
    .returning({ id: clientIntegrations.id });
  return created.id;
}

/** App desinstalado na loja: o token deixa de valer. Mantém o histórico coletado. */
export async function markShopUninstalled(shop: string) {
  await db
    .update(clientIntegrations)
    .set({
      credentialCipher: null,
      status: "erro",
      lastError: "O app foi desinstalado na loja Shopify — reconecte a loja.",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(clientIntegrations.platform, "shopify"),
        eq(clientIntegrations.externalAccountId, shop),
      ),
    );
}

/** shop/redact (48h após a desinstalação): apaga tudo o que temos da loja. */
export async function redactShop(shop: string) {
  const rows = await db
    .select({ id: clientIntegrations.id, clientId: clientIntegrations.clientId })
    .from(clientIntegrations)
    .where(
      and(
        eq(clientIntegrations.platform, "shopify"),
        eq(clientIntegrations.externalAccountId, shop),
      ),
    );
  for (const r of rows) {
    await db
      .delete(metricSnapshots)
      .where(and(eq(metricSnapshots.clientId, r.clientId), eq(metricSnapshots.platform, "shopify")));
    await db.delete(clientIntegrations).where(eq(clientIntegrations.id, r.id));
  }
}
