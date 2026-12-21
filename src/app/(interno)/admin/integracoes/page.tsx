import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getPlatformCredential, usesOxfordConnections } from "@/lib/ads/credentials";
import { requireAdmin } from "@/lib/session";
import { missingGoogleEnv, googleRedirectUri } from "@/lib/ads/google-oauth";
import { isSampleMode } from "@/lib/ads";
import { getShopifyAppStatus } from "@/lib/shopify/app-credentials";
import {
  SHOPIFY_SCOPES,
  shopifyRedirectUri,
  shopifyWebhookUri,
} from "@/lib/shopify/oauth";
import { IntegracoesClient } from "./integracoes-client";

// Conexões da Oxford com as plataformas de anúncio (nível empresa).
export default async function IntegracoesPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string }>;
}) {
  // Conexões globais da Oxford: outra organização não as vê (até a Fase 5).
  const admin = await requireAdmin();
  if (!usesOxfordConnections(admin.organizationId)) notFound();
  const { google } = await searchParams;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const [meta, googleCred, shopify] = await Promise.all([
    getPlatformCredential("meta_ads"),
    getPlatformCredential("google_ads"),
    getShopifyAppStatus(),
  ]);
  const origin = `${proto}://${host}`;

  return (
    <IntegracoesClient
      sampleMode={isSampleMode()}
      meta={{
        connected: Boolean(meta) || Boolean(process.env.META_ACCESS_TOKEN),
        viaEnv: !meta && Boolean(process.env.META_ACCESS_TOKEN),
        label: meta?.accountLabel ?? null,
        updatedAt: meta?.updatedAt.toISOString() ?? null,
      }}
      google={{
        connected: Boolean(googleCred) || Boolean(process.env.GOOGLE_ADS_REFRESH_TOKEN),
        viaEnv: !googleCred && Boolean(process.env.GOOGLE_ADS_REFRESH_TOKEN),
        label: googleCred?.accountLabel ?? null,
        updatedAt: googleCred?.updatedAt.toISOString() ?? null,
        missingEnv: missingGoogleEnv(),
      }}
      googleStatus={google ?? null}
      googleCallbackUrl={googleRedirectUri(origin)}
      shopify={{
        ...shopify,
        redirectUrl: shopifyRedirectUri(origin),
        webhookUrl: shopifyWebhookUri(origin),
        appUrl: origin,
        scopes: SHOPIFY_SCOPES,
      }}
    />
  );
}
