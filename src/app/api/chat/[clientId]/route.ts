import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { listMessages, markChatRead } from "@/lib/chat-service";
import { listTypingAgents } from "@/lib/agents/team-chat-service";

export const dynamic = "force-dynamic";

/**
 * Mensagens recentes do chat de um cliente (a tela consulta a cada poucos
 * segundos). Com `?visto=1` marca o chat como lido para quem está olhando.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ clientId: string }> },
) {
  const { clientId } = await params;
  const user = await getCurrentUser();
  if (!user || !user.isActive) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  if (!(await canAccessClient(user, clientId))) {
    return NextResponse.json({ error: "Sem acesso a este chat." }, { status: 403 });
  }
  const messages = await listMessages(user, clientId);
  if (req.nextUrl.searchParams.get("visto") === "1") {
    await markChatRead(user, clientId);
  }
  // Agentes respondendo agora neste chat (indicador "digitando…").
  const typing = await listTypingAgents(user, clientId);
  return NextResponse.json({ messages, typing }, { headers: { "Cache-Control": "no-store" } });
}
