import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { processDueSchedules } from "@/lib/agents/schedule-runner";
import { processDueAgentTasks } from "@/lib/agents/task-runner";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";
// Cada chamada roda até 3 agendamentos em paralelo; o provedor pode levar dezenas de segundos.
export const maxDuration = 120;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+/i.test(header)) return false;
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Dispara os agendamentos vencidos dos agentes de IA e as tarefas cujo responsável é um agente e a data de início chegou. Um agendador externo
 * (GitHub Actions, ver .github/workflows/agentes-agendados.yml) chama isto com
 * `Authorization: Bearer $CRON_SECRET`, o mesmo segredo dos avisos de chamados.
 */
export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 503 });
  }
  if (!authorized(req)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  try {
    // Independentes: uma falha em tarefas não impede os agendamentos (e vice-versa).
    const [schedules, agentTasks] = await Promise.allSettled([processDueSchedules(), processDueAgentTasks()]);
    if (schedules.status === "rejected") log.error("[agentes] agendador falhou", { err: schedules.reason });
    if (agentTasks.status === "rejected") log.error("[agentes] tarefas de agente falharam", { err: agentTasks.reason });
    if (schedules.status === "rejected" && agentTasks.status === "rejected") throw new Error("ambos falharam");
    return NextResponse.json({
      ok: true,
      ...(schedules.status === "fulfilled" ? schedules.value : { ran: 0 }),
      tasks: agentTasks.status === "fulfilled" ? agentTasks.value.ran : 0,
    });
  } catch (err) {
    log.error("[agentes] agendador falhou", { err });
    return NextResponse.json({ error: "Falha ao processar agendamentos." }, { status: 500 });
  }
}
