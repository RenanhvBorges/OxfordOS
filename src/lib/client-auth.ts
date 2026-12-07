import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { decrypt, encrypt } from "./crypto";
import { db } from "@/db";
import {
  clientUsers,
  clients,
  clientMagicLinks,
  clientSessions,
} from "@/db/schema";
import { eq, and, gt, isNull } from "drizzle-orm";
import { CLIENT_COOKIE } from "./client-cookie";
import { getRequestOrigin } from "./request-origin";
import { generateToken, hashToken } from "./tokens";

/**
 * Autenticação do Modo Cliente — isolada da autenticação de colaboradores
 * (Better Auth). Login sem senha por magic link (decisão D18); a sessão do
 * cliente vive num cookie próprio (`oxford_client_session`).
 *
 * Sem envio de e-mail: o link é gerado sob demanda e entregue manualmente
 * pelo time da Oxford (WhatsApp etc.) — ver `generateClientAccessLink`.
 * Por isso não há fluxo de "esqueci meu acesso" self-service: sem um canal
 * verificado para entregar o link, mostrar/enviar por e-mail digitado
 * livremente permitiria que qualquer pessoa que soubesse o endereço de um
 * contato entrasse como ele.
 */

const SESSION_TTL_DAYS = 14;

export interface CurrentClient {
  clientUserId: string;
  name: string;
  email: string;
  clientId: string;
  clientName: string;
}

/**
 * Link de acesso ao portal de um contato. É PERMANENTE: não expira e pode ser
 * aberto quantas vezes for preciso (cada abertura inicia uma sessão). Chamar
 * de novo devolve o mesmo link. Para invalidá-lo, revogue o acesso do contato
 * (o próximo link gerado será outro). Não envia nada — o colaborador copia e
 * compartilha manualmente (WhatsApp etc).
 */
export async function generateClientAccessLink(clientUserId: string) {
  const [cu] = await db
    .select()
    .from(clientUsers)
    .where(eq(clientUsers.id, clientUserId))
    .limit(1);
  if (!cu || !cu.isActive) return { ok: false as const, error: "Contato inválido." };

  let token: string;
  if (cu.accessTokenCipher) {
    token = decrypt(cu.accessTokenCipher);
  } else {
    token = generateToken().token;
    await db
      .update(clientUsers)
      .set({ accessTokenHash: hashToken(token), accessTokenCipher: encrypt(token) })
      .where(eq(clientUsers.id, clientUserId));
  }

  // Domínio que o colaborador está usando agora (não uma URL fixa que envelhece).
  const url = `${await getRequestOrigin()}/portal/entrar/${token}`;
  return { ok: true as const, url };
}

/**
 * Cria a sessão do cliente e grava o cookie. O banco guarda só o hash do
 * token de sessão: um vazamento do banco não permite sequestrar sessões.
 */
async function startClientSession(clientUserId: string) {
  const { token: sessionToken, hash } = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(clientSessions).values({
    clientUserId,
    token: hash,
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
}

/**
 * Valida o link de acesso e inicia a sessão. Aceita o link permanente e, por
 * compatibilidade, links temporários antigos (30 min, uso único) ainda não usados.
 */
export async function consumeMagicLink(token: string) {
  // 1) Link permanente.
  const [permanent] = await db
    .select({ id: clientUsers.id, isActive: clientUsers.isActive })
    .from(clientUsers)
    .where(eq(clientUsers.accessTokenHash, hashToken(token)))
    .limit(1);
  if (permanent) {
    if (!permanent.isActive) return { ok: false as const, error: "Acesso desativado." };
    await startClientSession(permanent.id);
    return { ok: true as const };
  }

  // 2) Link temporário antigo (guardado como hash). Valida e marca como usado
  // no mesmo UPDATE: dois cliques simultâneos não abrem duas sessões.
  const [link] = await db
    .update(clientMagicLinks)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(clientMagicLinks.token, hashToken(token)),
        isNull(clientMagicLinks.usedAt),
        gt(clientMagicLinks.expiresAt, new Date()),
      ),
    )
    .returning();
  if (!link) return { ok: false as const, error: "Link inválido." };
  await startClientSession(link.clientUserId);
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
    .where(eq(clientSessions.token, hashToken(token)))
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
    await db.delete(clientSessions).where(eq(clientSessions.token, hashToken(token)));
    jar.delete(CLIENT_COOKIE);
  }
}
