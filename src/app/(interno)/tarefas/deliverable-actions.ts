"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { tasks, deliverables } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import { canAccessClient, canViewTask } from "@/lib/scope";
import { LIMITS, safeHttpsUrl } from "@/lib/validation";
import {
  createDeliverable,
  sendDeliverableForApproval,
} from "@/lib/deliverable-service";

export type DeliverableActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
};

/** Cria um entregável a partir de uma tarefa (com links do Drive). */
export async function createDeliverableAction(
  taskId: string,
  formData: FormData,
): Promise<DeliverableActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!can(user, "entregaveis.criar")) {
    return { ok: false, error: "Sem permissão para criar entregáveis." };
  }

  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task || !(await canViewTask(user, task))) {
    return { ok: false, error: "Tarefa não encontrada." };
  }
  if (!task.clientId) {
    return {
      ok: false,
      error: "A tarefa não tem cliente — não há quem aprovar.",
    };
  }

  const title = String(formData.get("title") ?? "").trim();
  if (!title) return { ok: false, error: "Dê um título voltado ao cliente." };
  if (title.length > LIMITS.title) return { ok: false, error: "Título longo demais." };
  const description = String(formData.get("description") ?? "").trim() || null;
  if (description && description.length > LIMITS.long) {
    return { ok: false, error: "Descrição longa demais." };
  }

  // Links: pares url/título repetidos no form. O cliente vai clicar neles,
  // então só https válido (barra phishing com javascript:, data: etc.).
  const urls = formData.getAll("linkUrl").map(String);
  const titles = formData.getAll("linkTitle").map(String);
  const raw = urls
    .map((url, i) => ({ url: url.trim(), title: titles[i]?.trim().slice(0, LIMITS.short) || null }))
    .filter((l) => l.url);
  if (raw.length > 20) return { ok: false, error: "Máximo de 20 links por entregável." };
  const links: { url: string; title: string | null }[] = [];
  for (const l of raw) {
    const url = safeHttpsUrl(l.url);
    if (!url) return { ok: false, error: `Link inválido (use https://): ${l.url.slice(0, 80)}` };
    links.push({ url, title: l.title });
  }

  await createDeliverable({
    clientId: task.clientId,
    taskId,
    title,
    description,
    createdBy: user.id,
    links,
  });

  revalidatePath("/tarefas/" + taskId);
  return { ok: true, message: "Entregável criado (rascunho)." };
}

/** Envia o entregável para aprovação do cliente. */
export async function sendDeliverableAction(
  taskId: string,
  deliverableId: string,
): Promise<DeliverableActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!(can(user, "entregaveis.enviar_cliente") || user.isAdmin)) {
    return { ok: false, error: "Sem permissão para enviar ao cliente." };
  }

  // Escopo: só envia entregável de cliente/tarefa que o usuário enxerga
  // (antes bastava a permissão, e um PM enviava entregáveis de qualquer cliente).
  const [d] = await db
    .select()
    .from(deliverables)
    .where(eq(deliverables.id, deliverableId))
    .limit(1);
  if (!d || d.taskId !== taskId || !(await canAccessClient(user, d.clientId))) {
    return { ok: false, error: "Entregável não encontrado." };
  }
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task || !(await canViewTask(user, task))) {
    return { ok: false, error: "Entregável não encontrado." };
  }

  const res = await sendDeliverableForApproval(deliverableId, user.id);
  if (!res.ok) return { ok: false, error: res.error };

  revalidatePath("/tarefas/" + taskId);
  const reminder =
    res.activeContacts > 0
      ? " Lembre de compartilhar o acesso ao portal com o cliente (aba Clientes)."
      : " Este cliente ainda não tem contato de portal cadastrado.";
  return {
    ok: true,
    message: "Enviado para aprovação." + reminder,
  };
}
