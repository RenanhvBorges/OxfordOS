import Link from "next/link";
import { requireAgentsUser } from "@/lib/agents/access";
import { listAgents } from "@/lib/agents/agent-service";
import { lastChatPreviews, listConversation } from "@/lib/agents/conversation-service";
import { stripMarkdown } from "@/lib/agents/schedule-format";
import { AgentAvatar } from "@/components/agent-avatar";
import { Card } from "@/components/ui";
import { ConversationChat } from "../conversation-chat";
import { clearPrivateChatAction, sendPrivateChatAction } from "./actions";

// A action chama o provedor de IA, que pode levar dezenas de segundos.
export const maxDuration = 120;

/** Chat privado do PM com cada um dos seus agentes. Só o dono vê as conversas. */
export default async function ChatPrivadoPage({ searchParams }: { searchParams: Promise<{ agente?: string }> }) {
  const [{ agente }, user] = await Promise.all([searchParams, requireAgentsUser()]);
  const agents = await listAgents(user.id);

  if (agents.length === 0) {
    return (
      <Card className="p-8 text-center text-sm text-ink-500">
        Você ainda não tem agentes.{" "}
        <Link href="/agentes/novo" className="font-medium text-brand-600 underline">
          Criar o primeiro
        </Link>
        .
      </Card>
    );
  }

  const selected = agents.find((a) => a.id === agente) ?? agents[0];
  const [messages, previews] = await Promise.all([
    listConversation("chat", user.id, selected.id),
    lastChatPreviews(user.id),
  ]);

  return (
    <div className="grid gap-4 md:grid-cols-[260px_1fr]">
      <Card className="h-fit overflow-hidden p-2">
        <ul>
          {agents.map((a) => {
            const prev = previews.get(a.id);
            const active = a.id === selected.id;
            return (
              <li key={a.id}>
                <Link
                  href={`/agentes/chat?agente=${a.id}`}
                  className={`flex items-center gap-3 rounded-lg px-2 py-2 transition-colors ${
                    active ? "bg-brand-50" : "hover:bg-ink-50"
                  }`}
                >
                  <AgentAvatar seed={a.seed} color={a.color} size={36} name={a.name} status={a.isActive ? "ativo" : "pausado"} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink-900">{a.name}</span>
                    <span className="block truncate text-xs text-ink-500">
                      {prev ? stripMarkdown(prev.body).slice(0, 50) : "Sem mensagens"}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>

      <ConversationChat
        key={selected.id}
        agentId={selected.id}
        agentName={selected.name}
        seed={selected.seed}
        color={selected.color}
        messages={messages}
        send={sendPrivateChatAction}
        clear={clearPrivateChatAction}
        intro="Chat privado: só você vê esta conversa. Por enquanto o agente não acessa dados das plataformas."
        emptyText="Comece a conversa com o seu agente."
        heightClass="h-[72vh]"
      />
    </div>
  );
}
