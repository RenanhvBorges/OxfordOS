import { SHOPIFY_API_VERSION, ShopifyApiError } from "./oauth";

interface GraphqlResponse<T> {
  data?: T;
  errors?: { message: string; extensions?: { code?: string } }[];
}

const MAX_ATTEMPTS = 4;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Chamada à Admin GraphQL API (somente leitura), com retry em limite de taxa. */
export async function shopifyGraphql<T>(
  shop: string,
  token: string,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(
      `https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": token,
        },
        body: JSON.stringify({ query, variables }),
        cache: "no-store",
      },
    );

    if (res.status === 429 && attempt < MAX_ATTEMPTS) {
      const wait = Number(res.headers.get("Retry-After")) || attempt * 2;
      await sleep(wait * 1000);
      continue;
    }
    if (res.status === 401) {
      throw new ShopifyApiError(
        "Acesso à Shopify negado (token revogado ou app desinstalado) — reconecte a loja.",
      );
    }
    if (res.status === 402 || res.status === 403 || res.status === 404 || res.status === 423) {
      throw new ShopifyApiError(
        `Loja indisponível na Shopify (HTTP ${res.status}) — verifique se a loja está ativa e se o app segue instalado.`,
      );
    }
    if (!res.ok) throw new ShopifyApiError(`Shopify API: HTTP ${res.status}`);

    const json = (await res.json().catch(() => ({}))) as GraphqlResponse<T>;
    if (json.errors?.length) {
      const throttled = json.errors.some((e) => e.extensions?.code === "THROTTLED");
      if (throttled && attempt < MAX_ATTEMPTS) {
        await sleep(attempt * 2000);
        continue;
      }
      const access = json.errors.some((e) => e.extensions?.code === "ACCESS_DENIED");
      throw new ShopifyApiError(
        access
          ? `Shopify: acesso negado (${json.errors[0].message}). Confira os escopos do app e reconecte a loja.`
          : `Shopify API: ${json.errors[0].message}`,
      );
    }
    if (!json.data) throw new ShopifyApiError("Shopify API: resposta vazia.");
    return json.data;
  }
}

/** Registra o webhook app/uninstalled da loja (falha silenciosa — melhor esforço). */
export async function registerUninstallWebhook(
  shop: string,
  token: string,
  callbackUrl: string,
): Promise<boolean> {
  try {
    const data = await shopifyGraphql<{
      webhookSubscriptionCreate: { userErrors: { message: string }[] };
    }>(
      shop,
      token,
      `mutation($url: URL!) {
        webhookSubscriptionCreate(
          topic: APP_UNINSTALLED
          webhookSubscription: { callbackUrl: $url, format: JSON }
        ) { userErrors { message } }
      }`,
      { url: callbackUrl },
    );
    const errs = data.webhookSubscriptionCreate.userErrors;
    // "já existe" conta como sucesso (reconexão da mesma loja).
    return errs.length === 0 || errs.every((e) => /already|taken|exist/i.test(e.message));
  } catch {
    return false;
  }
}
