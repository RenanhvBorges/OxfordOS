import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { canRespondToTicket, getTicketWithMessages } from "@/lib/ticket-service";
import { markReadByHref } from "@/lib/notification-service";
import { businessMinutesBetween, formatBusinessMinutes } from "@/lib/business-hours";
import { CATEGORY_LABEL, STATUS_LABEL, STATUS_COLOR, parseCategory } from "@/lib/ticket-meta";
import { Badge, Card } from "@/components/ui";
import { TicketThread } from "@/components/ticket-thread";
import { TZ } from "@/lib/dates";
import type { TicketStatus } from "@/db/schema";
import { TeamReplyForm } from "./reply-form";

const fmt = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TZ,
});

export default async function ChamadoDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const data = await getTicketWithMessages(user, id);
  // Escopo por cargo: fora dos seus clientes o chamado "não existe".
  if (!data || !(await canAccessClient(user, data.ticket.clientId))) notFound();
  const { ticket, messages } = data;
  const status = ticket.status as TicketStatus;
  const canRespond = await canRespondToTicket(user, ticket.clientId);

  await markReadByHref(user.id, `/chamados/${ticket.id}`);

  const remaining = businessMinutesBetween(new Date(), ticket.dueAt);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/chamados" className="text-sm text-brand-600 hover:underline">
          ← Chamados
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow text-xs text-ink-400">{ticket.clientName}</p>
            <h1 className="mt-1 font-display text-3xl text-ink-950">{ticket.subject}</h1>
            <p className="mt-1 text-sm text-ink-500">
              {CATEGORY_LABEL[parseCategory(ticket.category)]} · aberto por {ticket.openedByName} em{" "}
              {fmt.format(ticket.createdAt)}
            </p>
          </div>
          <Badge color={STATUS_COLOR[status]}>{STATUS_LABEL[status]}</Badge>
        </div>

        {status === "aberto" && (
          <p className={`mt-3 text-sm font-medium ${remaining <= 0 ? "text-danger" : remaining <= 180 ? "text-warning" : "text-ink-600"}`}>
            {remaining <= 0
              ? `Prazo encerrado há ${formatBusinessMinutes(remaining)} úteis (venceu em ${fmt.format(ticket.dueAt)})`
              : `Responder até ${fmt.format(ticket.dueAt)} — restam ${formatBusinessMinutes(remaining)} úteis`}
          </p>
        )}
      </div>

      <TicketThread messages={messages} viewer="equipe" />

      {status === "encerrado" ? (
        <Card className="p-6 text-center">
          <p className="text-sm text-ink-500">Chamado encerrado.</p>
        </Card>
      ) : canRespond ? (
        <Card className="p-6">
          <h2 className="mb-3 text-sm font-semibold text-ink-700">Resposta</h2>
          <TeamReplyForm ticketId={ticket.id} />
        </Card>
      ) : (
        <Card className="p-6">
          <p className="text-sm text-ink-500">
            Só o PM do cliente (ou um administrador) responde chamados. Você pode acompanhar a conversa aqui.
          </p>
        </Card>
      )}
    </div>
  );
}
