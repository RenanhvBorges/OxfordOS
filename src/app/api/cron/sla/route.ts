import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { processSlaReminders } from "@/lib/ticket-service";

export const dynamic = "force-dynamic";

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Dispara os avisos de prazo dos chamados sem depender de alguém estar com o
 * sistema aberto. Um agendador externo chama isto a cada poucos minutos com
 * `Authorization: Bearer $CRON_SECRET` (ver README).
 */
export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ error: "CRON_SECRET não configurado." }, { status: 503 });
  }
  if (!authorized(req)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const sent = await processSlaReminders();
  return NextResponse.json({ ok: true, sent });
}
