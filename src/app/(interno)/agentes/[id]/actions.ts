"use server";

import { revalidatePath } from "next/cache";
import { agentsUserOrError } from "@/lib/agents/access";
import { clearTestMessages, runTestMessage } from "@/lib/agents/run-service";
import {
  createSchedule,
  deleteSchedule,
  setScheduleEnabled,
  updateSchedule,
  type ScheduleInput,
} from "@/lib/agents/schedule-service";
import { runScheduleNow } from "@/lib/agents/schedule-runner";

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
  const res = await runScheduleNow(auth.user.id, scheduleId);
  revalidatePath(`/agentes/${agentId}`);
  return res.ok ? { ok: true, message: "Execução concluída. O resultado está na aba Log." } : { ok: false, error: res.error };
}
