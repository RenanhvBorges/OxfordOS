import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { listChatsForUser } from "@/lib/chat-service";

export default async function ChatIndexPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const chats = await listChatsForUser(user);

  // Abre direto a conversa com não lidas mais recente; senão, a mais recente.
  const target = chats.find((c) => c.unread > 0) ?? chats[0];
  if (target) redirect(`/chat/${target.clientId}`);

  return (
    <div className="flex flex-1 items-center justify-center p-10 text-center">
      <p className="text-sm text-ink-500">Nenhum cliente com chat disponível para você.</p>
    </div>
  );
}
