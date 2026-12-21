import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createHash, randomBytes } from "crypto";
import { decrypt, encrypt } from "./crypto";
import { orgOfClientAccessToken, orgOfClientMagicLink, orgOfClientSession } from "./db/system";
import { withTenant, type TenantTx } from "./db/tenant";
import { currentOrgId } from "./tenant-context";
import {
  clientUsers,
  clients,
  clientMagicLinks,
  clientSessions,
} from "@/db/schema";
import { eq, and, gt, isNull } from "drizzle-orm";
import { CLIENT_COOKIE } from "./client-cookie";
import { getRequestOrigin } from "./request-origin";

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
 *
 * Multi-tenant (Fase 2): o cliente não tem filiação a organização; a dele vem
 * do próprio registro (`client_users.organization_id`). As buscas por token
 * (link e cookie de sessão) são o único jeito de descobrir essa organização:
 * uma função de sistema (`lib/db/system.ts`, SECURITY DEFINER desde a 2c)
 * devolve SÓ a organização do token, e a leitura em si roda em `withTenant`
 * com o mesmo filtro — nunca lista nada. Daí em diante o portal usa
 * `withTenant(client.organizationId, …)`. Não use `tenantDb` no portal: ele
 * cairia na organização de um colaborador logado no mesmo navegador.
 */

const SESSION_TTL_DAYS = 14;

export interface CurrentClient {
  clientUserId: string;
  name: string;
  email: string;
  clientId: string;
  clientName: string;
  /** Organização (agência) dona do cliente — vem do registro, não do navegador. */
  organizationId: string;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Link de acesso ao portal de um contato. É PERMANENTE: não expira e pode ser
 * aberto quantas vezes for preciso (cada abertura inicia uma sessão). Chamar
 * de novo devolve o mesmo link. Para invalidá-lo, revogue o acesso do contato
 * (o próximo link gerado será outro). Não envia nada — o colaborador copia e
 * compartilha manualmente (WhatsApp etc).
 */
export async function generateClientAccessLink(clientUserId: string) {
  // Chamada pelo Modo Interno: organização do colaborador logado, com filtro
  // explícito (não depende só do RLS da 2c).
  const organizationId = await currentOrgId();
  const token = await withTenant(organizationId, async (tx) => {
    const [cu] = await tx
      .select()
      .from(clientUsers)
      .where(
        and(eq(clientUsers.id, clientUserId), eq(clientUsers.organizationId, organizationId)),
      )
      .limit(1);
    if (!cu || !cu.isActive) return null;
    if (cu.accessTokenCipher) return decrypt(cu.accessTokenCipher);
    const fresh = randomBytes(32).toString("hex");
    // Condicional: dois cliques simultâneos não geram dois links (o segundo
    // sobrescreveria o primeiro, já copiado). Quem perde usa o do vencedor.
    const [set] = await tx
      .update(clientUsers)
      .set({ accessTokenHash: hashToken(fresh), accessTokenCipher: encrypt(fresh) })
      .where(and(eq(clientUsers.id, clientUserId), isNull(clientUsers.accessTokenCipher)))
      .returning({ id: clientUsers.id });
    if (set) return fresh;
    const [winner] = await tx
      .select({ cipher: clientUsers.accessTokenCipher })
      .from(clientUsers)
      .where(eq(clientUsers.id, clientUserId))
      .limit(1);
    return winner?.cipher ? decrypt(winner.cipher) : null;
  });
  if (!token) return { ok: false as const, error: "Contato inválido." };

  // Domínio que o colaborador está usando agora (não uma URL fixa que envelhece).
  const url = `${await getRequestOrigin()}/portal/entrar/${token}`;
  return { ok: true as const, url };
}

/** Grava a sessão do cliente na organização dele (dentro da transação recebida). */
async function insertClientSession(
  tx: TenantTx,
  clientUserId: string,
  organizationId: string,
) {
  const sessionToken = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  // organizationId explícito: a sessão é da org do contato, sem depender do DEFAULT.
  await tx.insert(clientSessions).values({
    organizationId,
    clientUserId,
    token: sessionToken,
    expiresAt,
  });
  return { sessionToken, expiresAt };
}

/** Grava o cookie da sessão do cliente. */
async function setClientCookie(sessionToken: string, expiresAt: Date) {
  const jar = await cookies();
  jar.set(CLIENT_COOKIE, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

type LinkResult =
  | { ok: true; sessionToken: string; expiresAt: Date }
  | { ok: false; error: string };

/**
 * Valida o link de acesso e grava a sessão no banco, na organização do
 * contato (sem cookie — separado para poder ser testado fora de requisição).
 * Aceita o link permanente e, por compatibilidade, links temporários antigos
 * (30 min, uso único) ainda não usados.
 */
export async function openClientSessionFromLink(token: string): Promise<LinkResult> {
  // 1) Link permanente. Busca de sistema: o token é o que revela a organização.
  const tokenHash = hashToken(token);
  const permanentOrg = await orgOfClientAccessToken(tokenHash);
  if (permanentOrg) {
    const res = await withTenant(permanentOrg, async (tx) => {
      const [permanent] = await tx
        .select({ id: clientUsers.id, isActive: clientUsers.isActive })
        .from(clientUsers)
        .where(and(eq(clientUsers.organizationId, permanentOrg), eq(clientUsers.accessTokenHash, tokenHash)))
        .limit(1);
      if (!permanent) return null;
      if (!permanent.isActive) return "inativo" as const;
      return insertClientSession(tx, permanent.id, permanentOrg);
    });
    if (res === "inativo") return { ok: false, error: "Acesso desativado." };
    if (res) return { ok: true, ...res };
  }

  // 2) Link temporário antigo.
  const linkOrg = await orgOfClientMagicLink(token);
  if (!linkOrg) return { ok: false, error: "Link inválido." };
  const [link] = await withTenant(linkOrg, (tx) =>
    tx
      .select({
        id: clientMagicLinks.id,
        clientUserId: clientMagicLinks.clientUserId,
        organizationId: clientUsers.organizationId,
        isActive: clientUsers.isActive,
      })
      .from(clientMagicLinks)
      .innerJoin(clientUsers, eq(clientMagicLinks.clientUserId, clientUsers.id))
      .where(
        and(
          eq(clientMagicLinks.organizationId, linkOrg),
          eq(clientUsers.organizationId, linkOrg),
          eq(clientMagicLinks.token, token),
          isNull(clientMagicLinks.usedAt),
          gt(clientMagicLinks.expiresAt, new Date()),
        ),
      )
      .limit(1),
  );
  if (!link) return { ok: false, error: "Link inválido." };
  // Contato desativado não abre sessão (antes a sessão era criada e só
  // barrada depois, gastando o link).
  if (!link.isActive) return { ok: false, error: "Acesso desativado." };

  // Uso único: marca e cria a sessão juntos, e a marcação é condicional
  // (usedAt nulo) — dois cliques simultâneos não geram duas sessões.
  const s = await withTenant(link.organizationId, async (tx) => {
    const [used] = await tx
      .update(clientMagicLinks)
      .set({ usedAt: new Date() })
      .where(and(eq(clientMagicLinks.id, link.id), isNull(clientMagicLinks.usedAt)))
      .returning({ id: clientMagicLinks.id });
    if (!used) return null;
    return insertClientSession(tx, link.clientUserId, link.organizationId);
  });
  if (!s) return { ok: false, error: "Link inválido." };
  return { ok: true, ...s };
}

/** Valida o link de acesso, inicia a sessão e grava o cookie. */
export async function consumeMagicLink(token: string) {
  const res = await openClientSessionFromLink(token);
  if (!res.ok) return { ok: false as const, error: res.error };
  await setClientCookie(res.sessionToken, res.expiresAt);
  return { ok: true as const };
}

/**
 * Cliente dono de uma sessão do portal (pelo token do cookie). Busca de
 * sistema: é ela que diz a organização. Sessão vencida ou contato inativo → null.
 */
export async function findClientBySessionToken(token: string): Promise<CurrentClient | null> {
  const orgId = await orgOfClientSession(token);
  if (!orgId) return null;
  const [row] = await withTenant(orgId, (tx) =>
    tx
      .select({
        clientUserId: clientUsers.id,
        name: clientUsers.name,
        email: clientUsers.email,
        isActive: clientUsers.isActive,
        clientId: clients.id,
        clientName: clients.name,
        organizationId: clients.organizationId,
        expiresAt: clientSessions.expiresAt,
      })
      .from(clientSessions)
      .innerJoin(clientUsers, eq(clientSessions.clientUserId, clientUsers.id))
      // Contato, cliente e sessão têm de ser da mesma organização; se algum dia
      // divergirem, não há sessão (falha fechada) em vez de operar na org errada.
      .innerJoin(
        clients,
        and(
          eq(clientUsers.clientId, clients.id),
          eq(clients.organizationId, clientUsers.organizationId),
        ),
      )
      .where(
        and(
          eq(clientSessions.organizationId, orgId),
          eq(clientSessions.token, token),
          eq(clientSessions.organizationId, clientUsers.organizationId),
        ),
      )
      .limit(1),
  );

  if (!row || !row.isActive || row.expiresAt < new Date()) return null;
  return {
    clientUserId: row.clientUserId,
    name: row.name,
    email: row.email,
    clientId: row.clientId,
    clientName: row.clientName,
    organizationId: row.organizationId,
  };
}

/** Cliente autenticado no portal (a partir do cookie de sessão). */
export const getCurrentClient = cache(async (): Promise<CurrentClient | null> => {
  const jar = await cookies();
  const token = jar.get(CLIENT_COOKIE)?.value;
  if (!token) return null;
  return findClientBySessionToken(token);
});

export async function clientLogout() {
  const jar = await cookies();
  const token = jar.get(CLIENT_COOKIE)?.value;
  if (token) {
    // Apaga só a sessão deste token, na organização dela (o cliente pode já
    // estar inválido).
    const orgId = await orgOfClientSession(token);
    if (orgId) {
      await withTenant(orgId, (tx) =>
        tx
          .delete(clientSessions)
          .where(and(eq(clientSessions.organizationId, orgId), eq(clientSessions.token, token))),
      );
    }
    jar.delete(CLIENT_COOKIE);
  }
}
