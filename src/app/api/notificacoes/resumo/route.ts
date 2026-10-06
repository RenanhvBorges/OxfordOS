import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { listNotifications, unreadCount } from "@/lib/notification-service";
import { processSlaRemindersIfDue } from "@/lib/ticket-service";
import { totalChatUnread } from "@/lib/chat-service";

export const dynamic = "force-dynamic";

/**
 * Chamado a cada minuto pelo navegador logado: dispara os avisos de prazo
 * pendentes e devolve as não lidas (para o contador e o aviso na tela).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.isActive) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  await processSlaRemindersIfDue();
  const [unread, latest, chatUnread] = await Promise.all([
    unreadCount(user.id),
    listNotifications(user.id, 5),
    totalChatUnread(user),
  ]);
  return NextResponse.json(
    {
      unread,
      chatUnread,
      latest: latest
        .filter((n) => !n.readAt)
        .map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
