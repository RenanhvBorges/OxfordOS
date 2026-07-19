import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { db } from "@/db";
import {
  clientUsers,
  clients,
  clientMagicLinks,
  clientSessions,
} from "@/db/schema";
import { eq, and, gt, isNull } from "drizzle-orm";
import { sendEmail } from "./email";
import { CLIENT_COOKIE } from "./client-cookie";

/**
 * Autenticação do Modo Cliente — isolada da autenticação de colaboradores
 * (Better Auth). Login sem senha por magic link (decisão D18); a sessão do
 * cliente vive num cookie próprio (`oxford_client_session`).
 */

const MAGIC_TTL_MIN = 30;
const SESSION_TTL_DAYS = 14;

export interface CurrentClient {
  clientUserId: string;
  name: string;
  email: string;
  clientId: string;
  clientName: string;
}

/** Gera e envia um magic link de acesso ao portal para um contato do cliente. */
export async function sendClientMagicLink(clientUserId: string) {
  const [cu] = await db
    .select()
    .from(clientUsers)
    .where(eq(clientUsers.id, clientUserId))
    .limit(1);
  if (!cu || !cu.isActive) return { ok: false as const, error: "Contato inválido." };

  const token = randomBytes(32).toString("hex");
  await db.insert(clientMagicLinks).values({
    clientUserId,
    token,
    expiresAt: new Date(Date.now() + MAGIC_TTL_MIN * 60 * 1000),
  });

  const url = `${process.env.APP_URL}/portal/entrar/${token}`;
  await sendEmail({
    to: cu.email,
    subject: "Seu acesso ao portal da Oxford",
    body: `Olá, ${cu.name}!\n\nAcesse o portal para acompanhar e aprovar entregas:\n${url}\n\nO link expira em ${MAGIC_TTL_MIN} minutos.`,
  });
  return { ok: true as const };
}

/** Envia magic link a partir do e-mail (fluxo self-service na tela do portal). */
export async function requestClientMagicLinkByEmail(email: string) {
  const [cu] = await db
    .select()
    .from(clientUsers)
    .where(eq(clientUsers.email, email.toLowerCase().trim()))
    .limit(1);
  // Resposta neutra: não revela se o e-mail existe.
  if (cu && cu.isActive) await sendClientMagicLink(cu.id);
  return { ok: true as const };
}

/** Valida o magic link e cria a sessão de cliente (cookie). Retorna sucesso. */
export async function consumeMagicLink(token: string) {
  const [link] = await db
    .select()
    .from(clientMagicLinks)
    .where(
      and(
        eq(clientMagicLinks.token, token),
        isNull(clientMagicLinks.usedAt),
        gt(clientMagicLinks.expiresAt, new Date()),
      ),
    )
    .limit(1);
  if (!link) return { ok: false as const, error: "Link inválido ou expirado." };

  await db
    .update(clientMagicLinks)
    .set({ usedAt: new Date() })
    .where(eq(clientMagicLinks.id, link.id));

  const sessionToken = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(clientSessions).values({
    clientUserId: link.clientUserId,
    token: sessionToken,
    expiresAt,
  });

  const jar = await cookies();
  jar.set(CLIENT_COOKIE, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return { ok: true as const };
}

/** Cliente autenticado no portal (a partir do cookie de sessão). */
export const getCurrentClient = cache(async (): Promise<CurrentClient | null> => {
  const jar = await cookies();
  const token = jar.get(CLIENT_COOKIE)?.value;
  if (!token) return null;

  const [row] = await db
    .select({
      clientUserId: clientUsers.id,
      name: clientUsers.name,
      email: clientUsers.email,
      isActive: clientUsers.isActive,
      clientId: clients.id,
      clientName: clients.name,
      expiresAt: clientSessions.expiresAt,
    })
    .from(clientSessions)
    .innerJoin(clientUsers, eq(clientSessions.clientUserId, clientUsers.id))
    .innerJoin(clients, eq(clientUsers.clientId, clients.id))
    .where(eq(clientSessions.token, token))
    .limit(1);

  if (!row || !row.isActive || row.expiresAt < new Date()) return null;
  return {
    clientUserId: row.clientUserId,
    name: row.name,
    email: row.email,
    clientId: row.clientId,
    clientName: row.clientName,
  };
});

export async function clientLogout() {
  const jar = await cookies();
  const token = jar.get(CLIENT_COOKIE)?.value;
  if (token) {
    await db.delete(clientSessions).where(eq(clientSessions.token, token));
    jar.delete(CLIENT_COOKIE);
  }
}
