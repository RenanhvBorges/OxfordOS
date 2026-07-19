"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { clientIntegrations, AD_PLATFORM, type AdPlatform } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import { encrypt } from "@/lib/crypto";
import { syncIntegration } from "@/lib/metrics-service";

export type IntegrationResult = { ok: boolean; error?: string; message?: string };

/** Cadastra ou atualiza a integração de uma plataforma para o cliente. */
export async function saveIntegrationAction(
  clientId: string,
  formData: FormData,
): Promise<IntegrationResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!(can(user, "clientes.gerenciar_integracoes") || user.isAdmin)) {
    return { ok: false, error: "Sem permissão para gerenciar integrações." };
  }

  const platform = String(formData.get("platform") ?? "") as AdPlatform;
  if (!AD_PLATFORM.includes(platform)) {
    return { ok: false, error: "Plataforma inválida." };
  }
  const externalAccountId = String(formData.get("externalAccountId") ?? "").trim();
  if (!externalAccountId) {
    return { ok: false, error: "Informe o ID da conta de anúncios." };
  }
  const rawCredential = String(formData.get("credential") ?? "").trim();

  // Cifra a credencial só se veio uma nova (mantém a anterior se em branco).
  const credentialCipher = rawCredential ? encrypt(rawCredential) : undefined;

  const [match] = await db
    .select()
    .from(clientIntegrations)
    .where(
      and(
        eq(clientIntegrations.clientId, clientId),
        eq(clientIntegrations.platform, platform),
      ),
    )
    .limit(1);

  if (match) {
    await db
      .update(clientIntegrations)
      .set({
        externalAccountId,
        ...(credentialCipher ? { credentialCipher } : {}),
        status: "ativa",
        updatedAt: new Date(),
      })
      .where(eq(clientIntegrations.id, match.id));
  } else {
    await db.insert(clientIntegrations).values({
      clientId,
      platform,
      externalAccountId,
      credentialCipher: credentialCipher ?? null,
      status: "ativa",
    });
  }

  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: "Integração salva." };
}

export async function syncIntegrationAction(
  integrationId: string,
  clientId: string,
): Promise<IntegrationResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!(can(user, "clientes.gerenciar_integracoes") || user.isAdmin)) {
    return { ok: false, error: "Sem permissão." };
  }
  const res = await syncIntegration(integrationId);
  revalidatePath(`/clientes/${clientId}`);
  if (!res.ok) return { ok: false, error: res.error ?? "Sync sem dados." };
  return { ok: true, message: `Sincronizado (${res.periods} período(s)).` };
}

export async function removeIntegrationAction(
  integrationId: string,
  clientId: string,
): Promise<IntegrationResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!(can(user, "clientes.gerenciar_integracoes") || user.isAdmin)) {
    return { ok: false, error: "Sem permissão." };
  }
  await db.delete(clientIntegrations).where(eq(clientIntegrations.id, integrationId));
  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: "Integração removida." };
}
