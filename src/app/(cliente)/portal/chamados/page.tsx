import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentClient } from "@/lib/client-auth";
import { listTicketsForClient } from "@/lib/ticket-service";
import { CATEGORY_LABEL, STATUS_LABEL, STATUS_COLOR, parseCategory } from "@/lib/ticket-meta";
import { Badge, Card } from "@/components/ui";
import { TZ } from "@/lib/dates";
import type { TicketStatus } from "@/db/schema";
import { NewTicketForm } from "./new-ticket-form";

const fmt = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TZ,
});

export default async function PortalChamadosPage() {
  const client = await getCurrentClient();
  if (!client) redirect("/portal/login");

  const tickets = await listTicketsForClient(client.organizationId, client.clientId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-xs text-ink-400">Fale com a Oxford</p>
          <h1 className="mt-1 font-display text-3xl text-ink-950">Chamados</h1>
          <p className="mt-1 text-sm text-ink-500">
            Peça algo à Oxford e acompanhe aqui. Resposta em até 24 horas úteis.
          </p>
        </div>
      </div>

      <NewTicketForm />

      {tickets.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">Você ainda não abriu nenhum chamado.</p>
        </Card>
      ) : (
        <Card className="divide-y divide-ink-100 p-0">
          {tickets.map((t) => (
            <Link
              key={t.id}
              href={`/portal/chamados/${t.id}`}
              className="flex items-start justify-between gap-4 p-5 transition-colors hover:bg-ink-50"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink-900">{t.subject}</p>
                <p className="mt-0.5 text-xs text-ink-500">
                  {CATEGORY_LABEL[parseCategory(t.category)]} · aberto em {fmt.format(t.createdAt)}
                </p>
              </div>
              <Badge color={STATUS_COLOR[t.status as TicketStatus] ?? "slate"}>
                {STATUS_LABEL[t.status as TicketStatus] ?? t.status}
              </Badge>
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}
