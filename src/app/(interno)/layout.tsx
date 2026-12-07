import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { materializeRecurrencesIfDue } from "@/lib/recurrence";
import { getCurrentUser } from "@/lib/session";
import { isHead } from "@/lib/org";
import { SideNav, type NavItem } from "@/components/nav";
import { LogoutButton } from "@/components/logout-button";
import { NotificationPoller } from "@/components/notification-poller";
import { unreadCount } from "@/lib/notification-service";
import { totalChatUnread } from "@/lib/chat-service";
import { openTicketCountForUser, processSlaRemindersIfDue } from "@/lib/ticket-service";
import { Badge } from "@/components/ui";
import { canUseAgents } from "@/lib/agents/access";

export default async function InternoLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();

  // Sessão ausente ou colaborador desativado → login.
  if (!user) redirect("/login");
  if (!user.isActive) redirect("/login");

  // Tarefas recorrentes: gera as ocorrências pendentes em segundo plano,
  // depois de responder (no máximo a cada 30 min).
  after(materializeRecurrencesIfDue);
  // Avisos de prazo dos chamados (no máx. 1x por minuto).
  after(processSlaRemindersIfDue);

  const canSeeTickets =
    user.isAdmin || user.permissions.has("clientes.ver") || isHead(user.roleKeys);
  const [unread, openTickets, chatUnread] = await Promise.all([
    unreadCount(user.id),
    canSeeTickets ? openTicketCountForUser(user) : Promise.resolve(0),
    totalChatUnread(user),
  ]);

  const items: NavItem[] = [
    { href: "/", label: "Tarefas" },
    { href: "/filas", label: "Filas por área" },
  ];
  items.push({ href: "/chat", label: "Chat", badge: chatUnread });
  if (canSeeTickets) {
    items.push({ href: "/chamados", label: "Chamados", badge: openTickets });
  }
  items.push({ href: "/notificacoes", label: "Notificações", badge: unread });
  if (
    user.isAdmin ||
    user.permissions.has("gestao.ver_empresa") ||
    user.permissions.has("gestao.ver_setor") ||
    user.permissions.has("tarefas.ver_todas")
  ) {
    items.push({ href: "/gestao", label: "Dashboard" });
  }
  if (user.isAdmin || user.permissions.has("clientes.ver")) {
    items.push({ href: "/clientes", label: "Clientes" });
    items.push({ href: "/onboarding", label: "Onboarding" });
  }
  if (canUseAgents(user)) {
    items.push({ href: "/agentes", label: "Agentes" });
  }
  if (isHead(user.roleKeys) || user.isAdmin) {
    items.push({ href: "/head", label: "Painel do Head" });
  }
  if (user.isAdmin) {
    items.push({ href: "/admin", label: "Administração" });
  }

  const initials = user.name
    .split(" ")
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase();

  return (
    <div className="flex min-h-screen">
      {/* Sidebar — Oxford Blue full-bleed com logo branco */}
      <aside className="flex w-64 flex-col bg-brand-500 p-5 text-white">
        <div className="mb-8 px-1 pt-1">
          <Image
            src="/brand/logo-horizontal-white.png"
            alt="Oxford Soluções Digitais"
            width={200}
            height={45}
            priority
            className="h-9 w-auto"
          />
        </div>

        <SideNav items={items} variant="on-blue" />

        <div className="mt-auto border-t border-white/15 pt-4">
          <div className="mb-3 flex items-center gap-3 px-1">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-xs font-semibold">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">
                {user.name}
              </p>
              <p className="truncate text-xs text-white/60">{user.email}</p>
            </div>
          </div>
          {user.isAdmin && (
            <Badge className="mb-2 bg-white/15 text-white">Admin</Badge>
          )}
          <div className="flex gap-1">
            <Link
              href="/conta"
              className="inline-flex h-8 items-center rounded-lg px-3 text-sm font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white"
            >
              Minha conta
            </Link>
            <LogoutButton />
          </div>
        </div>
      </aside>

      {/* Conteúdo */}
      <main className="flex-1 overflow-auto bg-paper">
        <div className="mx-auto max-w-5xl p-8 md:p-10">{children}</div>
      </main>
      <NotificationPoller initialUnread={unread} initialChatUnread={chatUnread} />
    </div>
  );
}
