"use server";

import { revalidatePath } from "next/cache";
import { agentsEnabled } from "@/lib/agents/access";
import { can, getCurrentUser, type CurrentUser } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import {
  deleteDocument,
  discardDirectivesDraft,
  getVersionContent,
  publishDirectivesDraft,
  restoreVersion,
  writeDirectives,
  writeDocument,
  type DocActor,
} from "@/lib/agents/document-service";
import { checkDocPath, isReservedPath } from "@/lib/agents/doc-paths";
import { isUuid } from "@/lib/agents/meta";

export type DocActionResult = { ok: boolean; error?: string; message?: string; content?: string; version?: number };

/** Toda ação confere: agentes ligados, sessão, permissão de edição e acesso ao cliente. */
async function guard(clientId: string): Promise<{ ok: true; user: CurrentUser; actor: DocActor } | { ok: false; error: string }> {
  if (!agentsEnabled()) return { ok: false, error: "Os agentes de IA estão desligados." };
  const user = await getCurrentUser();
  if (!user || !user.isActive) return { ok: false, error: "Sessão expirada. Entre novamente." };
  if (!isUuid(clientId)) return { ok: false, error: "Cliente não encontrado." };
  if (!can(user, "clientes.editar")) return { ok: false, error: "Você não tem permissão para editar documentos." };
  if (!(await canAccessClient(user, clientId))) return { ok: false, error: "Você não tem acesso a este cliente." };
  return { ok: true, user, actor: { userId: user.id, agentId: null, name: user.name } };
}

const refresh = (clientId: string) => revalidatePath(`/clientes/${clientId}/documentos`);

export async function saveDocumentAction(input: {
  clientId: string;
  path: string;
  content: string;
  expectedVersion: number | null;
}): Promise<DocActionResult> {
  const g = await guard(input.clientId);
  if (!g.ok) return g;
  const p = checkDocPath(input.path);
  if (!p.ok) return p;
  // As diretrizes têm ações próprias.
  if (isReservedPath(p.path)) return { ok: false, error: "Use a área de diretrizes para este caminho." };
  const res = await writeDocument({
    clientId: input.clientId,
    path: p.path,
    content: String(input.content ?? ""),
    expectedVersion: input.expectedVersion,
    actor: g.actor,
  });
  if (!res.ok) return res;
  refresh(input.clientId);
  return { ok: true, message: "Documento salvo.", version: res.version };
}

export async function deleteDocumentAction(clientId: string, path: string): Promise<DocActionResult> {
  const g = await guard(clientId);
  if (!g.ok) return g;
  const p = checkDocPath(path);
  if (!p.ok) return p;
  if (isReservedPath(p.path)) return { ok: false, error: "Use a área de diretrizes para este caminho." };
  await deleteDocument(clientId, p.path);
  refresh(clientId);
  return { ok: true, message: "Documento excluído." };
}

export async function restoreVersionAction(clientId: string, path: string, version: number): Promise<DocActionResult> {
  const g = await guard(clientId);
  if (!g.ok) return g;
  const p = checkDocPath(path);
  if (!p.ok) return p;
  if (!Number.isInteger(version)) return { ok: false, error: "Versão inválida." };
  const res = await restoreVersion({ clientId, path: p.path, version, actor: g.actor });
  if (!res.ok) return res;
  refresh(clientId);
  return { ok: true, message: `Versão ${version} restaurada como v${res.version}.`, version: res.version };
}

/** Conteúdo de uma versão antiga (para visualizar antes de restaurar). */
export async function viewVersionAction(clientId: string, path: string, version: number): Promise<DocActionResult> {
  const g = await guard(clientId);
  if (!g.ok) return g;
  const p = checkDocPath(path);
  if (!p.ok) return p;
  const content = await getVersionContent(clientId, p.path, version);
  return content === null ? { ok: false, error: "Versão não encontrada." } : { ok: true, content };
}

/** Diretrizes publicadas: só pessoas (nenhuma ferramenta de agente chega aqui). */
export async function saveDirectivesAction(input: {
  clientId: string;
  content: string;
  expectedVersion: number | null;
}): Promise<DocActionResult> {
  const g = await guard(input.clientId);
  if (!g.ok) return g;
  const res = await writeDirectives({
    clientId: input.clientId,
    content: String(input.content ?? ""),
    expectedVersion: input.expectedVersion,
    actor: g.actor,
  });
  if (!res.ok) return res;
  refresh(input.clientId);
  return { ok: true, message: "Diretrizes publicadas.", version: res.version };
}

export async function publishDraftAction(clientId: string): Promise<DocActionResult> {
  const g = await guard(clientId);
  if (!g.ok) return g;
  const res = await publishDirectivesDraft(clientId, g.actor);
  if (!res.ok) return res;
  refresh(clientId);
  return { ok: true, message: "Rascunho publicado como diretrizes oficiais." };
}

export async function discardDraftAction(clientId: string): Promise<DocActionResult> {
  const g = await guard(clientId);
  if (!g.ok) return g;
  await discardDirectivesDraft(clientId);
  refresh(clientId);
  return { ok: true, message: "Rascunho descartado." };
}

