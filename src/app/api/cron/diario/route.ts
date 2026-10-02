import { NextRequest, NextResponse } from "next/server";
import { materializeRecurrences } from "@/lib/recurrence";
import { syncAllIntegrations } from "@/lib/metrics-service";

/**
 * Rotina diária (Vercel Cron — ver vercel.json): gera as ocorrências de
 * tarefas recorrentes e coleta as métricas de anúncios de todos os clientes.
 *
 * Protegida por CRON_SECRET: a Vercel envia `Authorization: Bearer <secret>`.
 */
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const result: Record<string, unknown> = {};
  try {
    result.recurrence = await materializeRecurrences();
  } catch (err) {
    result.recurrenceError = err instanceof Error ? err.message : String(err);
  }
  try {
    result.ads = await syncAllIntegrations();
  } catch (err) {
    result.adsError = err instanceof Error ? err.message : String(err);
  }
  return NextResponse.json(result);
}
