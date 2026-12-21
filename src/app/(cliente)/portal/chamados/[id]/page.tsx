import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentClient } from "@/lib/client-auth";
import { getClientTicketWithMessages } from "@/lib/ticket-service";
import { CATEGORY_LABEL, STATUS_LABEL, STATUS_COLOR, parseCategory } from "@/lib/ticket-meta";
import { Badge, Card } from "@/components/ui";
import { TicketThread } from "@/components/ticket-thread";
import type { TicketStatus } from "@/db/schema";
import { ReplyForm } from "./reply-form";

export default async function PortalChamadoPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const client = await getCurrentClient();
  if (!client) redirect("/portal/login");

  // Isolamento: a consulta já filtra por organização e cliente; a conferência
  // abaixo fica como segunda barreira.
  const data = await getClientTicketWithMessages(client.organizationId, client.clientId, id);
  if (!data || data.ticket.clientId !== client.clientId) notFound();
  const { ticket, messages } = data;
  const status = ticket.status as TicketStatus;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/portal/chamados" className="text-sm text-brand-600 hover:underline">
          ← Chamados
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl text-ink-950">{ticket.subject}</h1>
            <p className="mt-1 text-sm text-ink-500">
              {CATEGORY_LABEL[parseCategory(ticket.category)]} · aberto por {ticket.openedByName}
            </p>
          </div>
          <Badge color={STATUS_COLOR[status]}>{STATUS_LABEL[status]}</Badge>
        </div>
        {status === "aberto" && (
          <p className="mt-2 text-sm text-ink-500">
            A Oxford responde em até 24 horas úteis (segunda a sexta, das 9h às 18h).
          </p>
        )}
      </div>

      <TicketThread messages={messages} viewer="cliente" />

      {status === "encerrado" ? (
        <Card className="p-6 text-center">
          <p className="text-sm text-ink-500">
            Este chamado foi encerrado. Precisa de mais alguma coisa? Abra um novo chamado.
          </p>
        </Card>
      ) : (
        <Card className="p-6">
          <h2 className="mb-3 text-sm font-semibold text-ink-700">
            {status === "respondido" ? "Responder" : "Acrescentar uma mensagem"}
          </h2>
          <ReplyForm ticketId={ticket.id} />
        </Card>
      )}
    </div>
  );
}
