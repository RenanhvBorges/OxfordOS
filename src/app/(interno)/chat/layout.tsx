import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { listChatsForUser } from "@/lib/chat-service";
import { ChatList } from "./chat-list";

/** Chat interno: lista de clientes à esquerda, conversa à direita. */
export default async function ChatLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const chats = await listChatsForUser(user);

  return (
    <div className="space-y-4">
      <div>
        <p className="eyebrow text-xs text-ink-400">Equipe</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">Chat</h1>
        <p className="mt-1 text-sm text-ink-500">
          Um grupo por cliente. Participa quem tem acesso ao cliente.
        </p>
      </div>
      <div className="grid h-[calc(100vh-15rem)] min-h-[28rem] grid-cols-1 overflow-hidden rounded-xl border border-ink-100 bg-white md:grid-cols-[18rem_1fr]">
        <aside className="overflow-y-auto border-b border-ink-100 md:border-b-0 md:border-r">
          <ChatList initial={chats} />
        </aside>
        <section className="flex min-h-0 flex-col">{children}</section>
      </div>
    </div>
  );
}
