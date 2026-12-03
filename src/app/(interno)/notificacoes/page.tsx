import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { listNotifications } from "@/lib/notification-service";
import { Card } from "@/components/ui";
import { TZ } from "@/lib/dates";
import { AgentAvatar, AgentTag } from "@/components/agent-avatar";
import { getAgentLooks } from "@/lib/agents/agent-service";
import { MarkAllReadButton } from "./mark-all-read";

const AGENT_HREF = /^\/agentes\/([0-9a-f-]{36})/i;

const fmt = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TZ,
});

export default async function NotificacoesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const items = await listNotifications(user.id);
  const unread = items.filter((n) => !n.readAt).length;
  // Notificações de agentes (href /agentes/<id>): mostra o avatar do agente do próprio usuário.
  const agentIds = items.flatMap((n) => (n.kind === "agente" && n.href ? [AGENT_HREF.exec(n.href)?.[1] ?? ""] : [])).filter(Boolean);
  const agentLooks = await getAgentLooks(user.id, [...new Set(agentIds)]);

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-xs text-ink-400">Avisos</p>
          <h1 className="mt-1 font-display text-4xl text-ink-950">Notificações</h1>
          <p className="mt-1 text-sm text-ink-500">
            Chamados novos e prazos de resposta (12h, 3h, 15min e encerramento).
          </p>
        </div>
        {unread > 0 && <MarkAllReadButton />}
      </div>

      {items.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">Nenhuma notificação por enquanto.</p>
        </Card>
      ) : (
        <Card className="divide-y divide-ink-100 p-0">
          {items.map((n) => {
            const look = n.kind === "agente" && n.href ? agentLooks.get(AGENT_HREF.exec(n.href)?.[1] ?? "") : undefined;
            const inner = (
              <div className="flex items-start gap-3 p-5">
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-accent-500"}`}
                />
                {look && <AgentAvatar seed={look.seed} color={look.color} size={32} name={look.name} />}
                <div className="min-w-0">
                  <p className={`flex flex-wrap items-center gap-1.5 text-sm ${n.readAt ? "text-ink-700" : "font-semibold text-ink-900"}`}>
                    {n.title}
                    {look && <AgentTag color={look.color} />}
                  </p>
                  {n.body && <p className="mt-0.5 text-sm text-ink-600">{n.body}</p>}
                  <p className="mt-1 text-xs text-ink-400">{fmt.format(n.createdAt)}</p>
                </div>
              </div>
            );
            return n.href ? (
              <Link key={n.id} href={n.href} className="block transition-colors hover:bg-ink-50">
                {inner}
              </Link>
            ) : (
              <div key={n.id}>{inner}</div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
