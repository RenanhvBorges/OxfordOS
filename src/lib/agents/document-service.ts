import "server-only";
import { tenantDb } from "@/lib/tenant-context";
import { clientDocuments, clientDocumentVersions, clients } from "@/db/schema";
import { and, asc, count, desc, eq, lt, sql } from "drizzle-orm";
import {
  DIRECTIVES_DRAFT_PATH,
  DIRECTIVES_PATH,
  MAX_DOC_CHARS,
  MAX_DOCS_PER_CLIENT,
  MAX_VERSIONS_PER_DOC,
  checkDocPath,
} from "./doc-paths";

/**
 * Documentos de cliente (quadro compartilhado entre pessoas e agentes).
 * Este serviço NÃO checa permissão: quem chama (tela ou ferramenta de agente) deve
 * validar antes que o ator pode acessar o cliente. Aqui ficam só as regras do dado:
 * tamanho, limites, versões e trava de edição simultânea.
 *
 * Multi-tenant: roda na organização corrente (tenantDb: usuário logado ou runAsOrg do
 * agente) e filtra organization_id; cliente de outra organização some (lista vazia,
 * leitura nula, gravação recusada).
 */

export interface DocActor {
  userId: string | null;
  agentId: string | null;
  name: string;
}

export interface DocSummary {
  id: string;
  path: string;
  size: number;
  version: number;
  updatedAt: string;
  updatedByName: string;
}

export interface DocFull extends DocSummary {
  content: string;
}

export async function listDocuments(clientId: string): Promise<DocSummary[]> {
  const rows = await tenantDb((tx, orgId) =>
    tx
      .select({
        id: clientDocuments.id,
        path: clientDocuments.path,
        size: sql<number>`length(${clientDocuments.content})::int`,
        version: clientDocuments.version,
        updatedAt: clientDocuments.updatedAt,
        updatedByName: clientDocuments.updatedByName,
      })
      .from(clientDocuments)
      .where(and(eq(clientDocuments.organizationId, orgId), eq(clientDocuments.clientId, clientId)))
      .orderBy(asc(clientDocuments.path)),
  );
  return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
}

export async function getDocument(clientId: string, path: string): Promise<DocFull | null> {
  const [r] = await tenantDb((tx, orgId) =>
    tx
      .select()
      .from(clientDocuments)
      .where(and(eq(clientDocuments.organizationId, orgId), eq(clientDocuments.clientId, clientId), eq(clientDocuments.path, path)))
      .limit(1),
  );
  if (!r) return null;
  return {
    id: r.id,
    path: r.path,
    content: r.content,
    size: r.content.length,
    version: r.version,
    updatedAt: r.updatedAt.toISOString(),
    updatedByName: r.updatedByName,
  };
}

export type WriteResult = { ok: true; version: number; created: boolean } | { ok: false; error: string };

/**
 * Grava um documento (cria ou atualiza) numa transação, com trava por documento.
 * `expectedVersion`: se informado e diferente da versão atual, recusa (alguém gravou antes).
 * Caminhos reservados (diretrizes) só passam com `allowReserved` (uso interno do serviço).
 */
export async function writeDocument(args: {
  clientId: string;
  path: string;
  content: string;
  mode?: "substituir" | "acrescentar";
  expectedVersion?: number | null;
  actor: DocActor;
  allowReserved?: boolean;
}): Promise<WriteResult> {
  const p = checkDocPath(args.path);
  if (!p.ok) return p;
  const path = p.path;
  if (!args.allowReserved && (path === DIRECTIVES_PATH || path === DIRECTIVES_DRAFT_PATH)) {
    return { ok: false, error: "Este caminho é reservado às diretrizes." };
  }
  const mode = args.mode ?? "substituir";

  return tenantDb(async (tx, orgId): Promise<WriteResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"doc:" + args.clientId + ":" + path}))`);
    const [cur] = await tx
      .select()
      .from(clientDocuments)
      .where(
        and(eq(clientDocuments.organizationId, orgId), eq(clientDocuments.clientId, args.clientId), eq(clientDocuments.path, path)),
      )
      .limit(1);

    if (args.expectedVersion != null && (cur?.version ?? 0) !== args.expectedVersion) {
      return {
        ok: false,
        error: `Conflito: o documento está na versão ${cur?.version ?? 0}, não na ${args.expectedVersion}. Leia de novo antes de gravar.`,
      };
    }

    const content = mode === "acrescentar" && cur ? cur.content + args.content : args.content;
    if (content.length > MAX_DOC_CHARS) {
      return { ok: false, error: `Documento acima do limite de ${MAX_DOC_CHARS} caracteres.` };
    }

    const by = { userId: args.actor.userId, agentId: args.actor.agentId, name: args.actor.name };
    if (!cur) {
      // Documento novo: o cliente precisa ser desta organização.
      const [owned] = await tx
        .select({ id: clients.id })
        .from(clients)
        .where(and(eq(clients.organizationId, orgId), eq(clients.id, args.clientId)))
        .limit(1);
      if (!owned) return { ok: false, error: "Cliente não encontrado." };
      const [{ n }] = await tx
        .select({ n: count() })
        .from(clientDocuments)
        .where(and(eq(clientDocuments.organizationId, orgId), eq(clientDocuments.clientId, args.clientId)));
      if (n >= MAX_DOCS_PER_CLIENT) {
        return { ok: false, error: `Limite de ${MAX_DOCS_PER_CLIENT} documentos por cliente atingido.` };
      }
      const [doc] = await tx
        .insert(clientDocuments)
        .values({
          organizationId: orgId,
          clientId: args.clientId,
          path,
          content,
          version: 1,
          updatedByUserId: by.userId,
          updatedByAgentId: by.agentId,
          updatedByName: by.name,
        })
        .returning({ id: clientDocuments.id });
      await tx.insert(clientDocumentVersions).values({
        organizationId: orgId,
        documentId: doc.id,
        version: 1,
        content,
        authorUserId: by.userId,
        authorAgentId: by.agentId,
        authorName: by.name,
      });
      return { ok: true, version: 1, created: true };
    }

    const version = cur.version + 1;
    await tx
      .update(clientDocuments)
      .set({
        content,
        version,
        updatedByUserId: by.userId,
        updatedByAgentId: by.agentId,
        updatedByName: by.name,
        updatedAt: new Date(),
      })
      .where(and(eq(clientDocuments.organizationId, orgId), eq(clientDocuments.id, cur.id)));
    await tx.insert(clientDocumentVersions).values({
      organizationId: orgId,
      documentId: cur.id,
      version,
      content,
      authorUserId: by.userId,
      authorAgentId: by.agentId,
      authorName: by.name,
    });
    // Mantém só as últimas versões (o conteúdo atual sempre está em client_documents).
    await tx
      .delete(clientDocumentVersions)
      .where(
        and(
          eq(clientDocumentVersions.organizationId, orgId),
          eq(clientDocumentVersions.documentId, cur.id),
          lt(clientDocumentVersions.version, version - MAX_VERSIONS_PER_DOC + 1),
        ),
      );
    return { ok: true, version, created: false };
  });
}

export interface DocVersionDTO {
  version: number;
  authorName: string;
  createdAt: string;
  size: number;
}

export async function listVersions(clientId: string, path: string): Promise<DocVersionDTO[]> {
  const rows = await tenantDb((tx, orgId) =>
    tx
      .select({
        version: clientDocumentVersions.version,
        authorName: clientDocumentVersions.authorName,
        createdAt: clientDocumentVersions.createdAt,
        size: sql<number>`length(${clientDocumentVersions.content})::int`,
      })
      .from(clientDocumentVersions)
      .innerJoin(clientDocuments, eq(clientDocuments.id, clientDocumentVersions.documentId))
      .where(
        and(
          eq(clientDocuments.organizationId, orgId),
          eq(clientDocumentVersions.organizationId, orgId),
          eq(clientDocuments.clientId, clientId),
          eq(clientDocuments.path, path),
        ),
      )
      .orderBy(desc(clientDocumentVersions.version))
      .limit(MAX_VERSIONS_PER_DOC),
  );
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

export async function getVersionContent(clientId: string, path: string, version: number): Promise<string | null> {
  const [r] = await tenantDb((tx, orgId) =>
    tx
      .select({ content: clientDocumentVersions.content })
      .from(clientDocumentVersions)
      .innerJoin(clientDocuments, eq(clientDocuments.id, clientDocumentVersions.documentId))
      .where(
        and(
          eq(clientDocuments.organizationId, orgId),
          eq(clientDocumentVersions.organizationId, orgId),
          eq(clientDocuments.clientId, clientId),
          eq(clientDocuments.path, path),
          eq(clientDocumentVersions.version, version),
        ),
      )
      .limit(1),
  );
  return r?.content ?? null;
}

/** Restaurar = gravar o conteúdo antigo como uma nova versão (o histórico nunca é reescrito). */
export async function restoreVersion(args: {
  clientId: string;
  path: string;
  version: number;
  actor: DocActor;
}): Promise<WriteResult> {
  const content = await getVersionContent(args.clientId, args.path, args.version);
  if (content === null) return { ok: false, error: "Versão não encontrada." };
  return writeDocument({
    clientId: args.clientId,
    path: args.path,
    content,
    actor: args.actor,
    allowReserved: args.path === DIRECTIVES_PATH || args.path === DIRECTIVES_DRAFT_PATH,
  });
}

/** Exclui um documento (só telas de pessoas; agentes não excluem). */
export async function deleteDocument(clientId: string, path: string): Promise<void> {
  await tenantDb((tx, orgId) =>
    tx
      .delete(clientDocuments)
      .where(and(eq(clientDocuments.organizationId, orgId), eq(clientDocuments.clientId, clientId), eq(clientDocuments.path, path))),
  );
}

/** Rascunho das diretrizes proposto por agente (ou pessoa). */
export function writeDirectivesDraft(args: { clientId: string; content: string; actor: DocActor; expectedVersion?: number | null }) {
  return writeDocument({
    clientId: args.clientId,
    path: DIRECTIVES_DRAFT_PATH,
    content: args.content,
    expectedVersion: args.expectedVersion,
    actor: args.actor,
    allowReserved: true,
  });
}

/** Diretrizes publicadas: só pessoas (a tela chama com o usuário logado). */
export function writeDirectives(args: { clientId: string; content: string; actor: DocActor; expectedVersion?: number | null }) {
  return writeDocument({
    clientId: args.clientId,
    path: DIRECTIVES_PATH,
    content: args.content,
    expectedVersion: args.expectedVersion,
    actor: args.actor,
    allowReserved: true,
  });
}

/** Publica o rascunho: vira o documento oficial e o rascunho é removido. */
export async function publishDirectivesDraft(clientId: string, actor: DocActor): Promise<WriteResult> {
  const draft = await getDocument(clientId, DIRECTIVES_DRAFT_PATH);
  if (!draft || !draft.content.trim()) return { ok: false, error: "Não há rascunho para publicar." };
  const res = await writeDirectives({ clientId, content: draft.content, actor });
  if (res.ok) await deleteDocument(clientId, DIRECTIVES_DRAFT_PATH);
  return res;
}

export async function discardDirectivesDraft(clientId: string): Promise<void> {
  await deleteDocument(clientId, DIRECTIVES_DRAFT_PATH);
}
