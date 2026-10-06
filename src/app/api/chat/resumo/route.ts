import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { listChatsForUser } from "@/lib/chat-service";

export const dynamic = "force-dynamic";

/** Lista de chats com não lidas (barra lateral do chat). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.isActive) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  const chats = await listChatsForUser(user);
  return NextResponse.json({ chats }, { headers: { "Cache-Control": "no-store" } });
}
