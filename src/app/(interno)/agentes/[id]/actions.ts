"use server";

import { revalidatePath } from "next/cache";
import { agentsUserOrError } from "@/lib/agents/access";
import { clearTestMessages, runTestMessage } from "@/lib/agents/conversation-service";
import {
  createSchedule,
  deleteSchedule,
  setScheduleEnabled,
  updateSchedule,
  type ScheduleInput,
} from "@/lib/agents/schedule-service";
import { runScheduleNow } from "@/lib/agents/schedule-runner";
import { checkCron, isValidTimezone, localToUtc, nextCronRuns } from "@/lib/agents/cron";
import { formatInTz } from "@/lib/agents/schedule-format";
import { getAgent } from "@/lib/agents/agent-service";
import { saveMemory } from "@/lib/agents/memory-service";
import { undoAgentAction } from "@/lib/agents/actions/executor";

export type TestActionResult = { ok: boolean; error?: string };

export async function sendTestMessageAction(agentId: string, message: string): Promise<TestActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await runTestMessage(auth.user.id, agentId, message);
  revalidatePath(`/agentes/${agentId}`);
  return res;
}

export async function clearTestAction(agentId: string): Promise<TestActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const ok = await clearTestMessages(auth.user.id, agentId);
  revalidatePath(`/agentes/${agentId}`);
  return ok ? { ok: true } : { ok: false, error: "Agente não encontrado." };
}

export type ScheduleActionResult = { ok: boolean; error?: string; message?: string };

export async function createScheduleAction(agentId: string, input: ScheduleInput): Promise<ScheduleActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await createSchedule(auth.user, agentId, input);
  if (res.ok) revalidatePath(`/agentes/${agentId}`);
  return res.ok ? { ok: true, message: "Agendamento criado." } : res;
}

export async function updateScheduleAction(
  agentId: string,
  scheduleId: string,
  input: ScheduleInput,
): Promise<ScheduleActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await updateSchedule(auth.user, scheduleId, input);
  if (res.ok) revalidatePath(`/agentes/${agentId}`);
  return res.ok ? { ok: true, message: "Agendamento salvo." } : res;
}

export async function toggleScheduleAction(
  agentId: string,
  scheduleId: string,
  enabled: boolean,
): Promise<ScheduleActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await setScheduleEnabled(auth.user, scheduleId, enabled);
  if (res.ok) revalidatePath(`/agentes/${agentId}`);
  return res;
}

export async function deleteScheduleAction(agentId: string, scheduleId: string): Promise<ScheduleActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await deleteSchedule(auth.user.id, scheduleId);
  if (res.ok) revalidatePath(`/agentes/${agentId}`);
  return res;
}

export async function runScheduleNowAction(agentId: string, scheduleId: string): Promise<ScheduleActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  const res = await runScheduleNow(auth.user, scheduleId);
  revalidatePath(`/agentes/${agentId}`);
  return res.ok ? { ok: true, message: "Execução concluída. O resultado está na aba Log." } : { ok: false, error: res.error };
}

/** Prévia das próximas execuções de uma frequência (cálculo no servidor, mesma regra do salvamento). */
export async function previewScheduleAction(input: {
  kind: string;
  cron: string;
  runAtLocal: string;
  timezone: string;
}): Promise<{ ok: true; runs: string[] } | { ok: false; error: string }> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  if (!isValidTimezone(input.timezone)) return { ok: false, error: "Fuso horário inválido." };
  if (input.kind === "uma_vez") {
    const at = localToUtc(input.runAtLocal, input.timezone);
    if (!at) return { ok: false, error: "Informe a data e a hora." };
    if (at.getTime() < Date.now() + 60_000) return { ok: false, error: "A data precisa estar no futuro." };
    return { ok: true, runs: [formatInTz(at, input.timezone)] };
  }
  const check = checkCron(input.cron, input.timezone);
  if (!check.ok) return check;
  return { ok: true, runs: nextCronRuns(input.cron.trim(), input.timezone, 5).map((d) => formatInTz(d, input.timezone)) };
}

export async function saveMemoryAction(agentId: string, content: string): Promise<{ ok: boolean; error?: string; message?: string }> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  // Só o dono edita a memória do próprio agente.
  const agent = await getAgent(auth.user.id, agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado." };
  const res = await saveMemory(agentId, String(content ?? ""));
  if (!res.ok) return res;
  revalidatePath(`/agentes/${agentId}`);
  return { ok: true, message: "Memória salva." };
}

/** Desfaz uma ação do agente (só o dono, pela interface; o agente nunca desfaz). */
export async function undoActionAction(agentId: string, logId: string): Promise<ScheduleActionResult> {
  const auth = await agentsUserOrError();
  if (!auth.ok) return auth;
  if (typeof logId !== "string" || !/^[0-9a-f-]{36}$/i.test(logId)) return { ok: false, error: "Registro inválido." };
  const res = await undoAgentAction(auth.user.id, auth.user.organizationId, logId);
  revalidatePath(`/agentes/${agentId}`);
  return res.ok ? { ok: true, message: res.message } : { ok: false, error: res.error };
}
