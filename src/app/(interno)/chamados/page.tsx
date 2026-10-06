import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { listTicketsForUser } from "@/lib/ticket-service";
import { businessMinutesBetween, formatBusinessMinutes } from "@/lib/business-hours";
import { CATEGORY_LABEL, STATUS_LABEL, STATUS_COLOR, parseCategory } from "@/lib/ticket-meta";
import { Badge, Card } from "@/components/ui";
import { TZ } from "@/lib/dates";
import { TICKET_STATUS, type TicketStatus } from "@/db/schema";

const fmt = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TZ,
});

const TABS: { key: TicketStatus; label: string }[] = [
  { key: "aberto", label: "Aguardando resposta" },
  { key: "respondido", label: "Respondidos" },
  { key: "encerrado", label: "Encerrados" },
];

/** Chamados do portal. PM e Gestor de Tráfego veem só os seus clientes. */
export default async function ChamadosPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { status: param } = await searchParams;
  const status = (TICKET_STATUS as readonly string[]).includes(param ?? "")
    ? (param as TicketStatus)
    : "aberto";
  const tickets = await listTicketsForUser(user, status);
  const now = new Date();

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Portal do cliente</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">Chamados</h1>
        <p className="mt-1 text-sm text-ink-500">
          Pedidos dos clientes à Oxford. O PM responde em até 24 horas úteis
          (segunda a sexta, 9h–18h).
        </p>
      </div>

      <div className="flex gap-1">
        {TABS.map((tab) => (
          <Link
            key={tab.key}
            href={tab.key === "aberto" ? "/chamados" : `/chamados?status=${tab.key}`}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              tab.key === status ? "bg-brand-500 text-white" : "text-ink-600 hover:bg-ink-100"
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {tickets.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">Nenhum chamado nesta lista.</p>
        </Card>
      ) : (
        <Card className="divide-y divide-ink-100 p-0">
          {tickets.map((t) => {
            const remaining = businessMinutesBetween(now, t.dueAt);
            const late = status === "aberto" && remaining <= 0;
            return (
              <Link
                key={t.id}
                href={`/chamados/${t.id}`}
                className="flex items-start justify-between gap-4 p-5 transition-colors hover:bg-ink-50"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink-900">{t.subject}</p>
                  <p className="mt-0.5 text-xs text-ink-500">
                    {t.clientName} · {CATEGORY_LABEL[parseCategory(t.category)]} · {t.openedByName} ·{" "}
                    {fmt.format(t.createdAt)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {status === "aberto" ? (
                    <Badge color={late ? "red" : remaining <= 180 ? "amber" : "slate"}>
                      {late
                        ? `Atrasado ${formatBusinessMinutes(remaining)}`
                        : `Restam ${formatBusinessMinutes(remaining)}`}
                    </Badge>
                  ) : (
                    <Badge color={STATUS_COLOR[t.status as TicketStatus]}>
                      {STATUS_LABEL[t.status as TicketStatus]}
                    </Badge>
                  )}
                </div>
              </Link>
            );
          })}
        </Card>
      )}
    </div>
  );
}
