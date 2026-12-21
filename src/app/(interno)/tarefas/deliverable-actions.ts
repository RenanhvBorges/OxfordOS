"use server";

import { revalidatePath } from "next/cache";
import { tenantDb } from "@/lib/tenant-context";
import { tasks } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getCurrentUser, can } from "@/lib/session";
import { canViewTask } from "@/lib/scope";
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

  const [task] = await tenantDb((tx) => tx.select().from(tasks).where(eq(tasks.id, taskId)).limit(1));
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
  const description = String(formData.get("description") ?? "").trim() || null;

  // Links: pares url/título repetidos no form.
  const urls = formData.getAll("linkUrl").map(String);
  const titles = formData.getAll("linkTitle").map(String);
  const links = urls
    .map((url, i) => ({ url: url.trim(), title: titles[i]?.trim() || null }))
    .filter((l) => l.url);

  await createDeliverable({
    organizationId: task.organizationId,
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

  const res = await sendDeliverableForApproval(deliverableId, user);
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
