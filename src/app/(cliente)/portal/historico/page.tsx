import { redirect } from "next/navigation";
import { getCurrentClient } from "@/lib/client-auth";
import { listDecisionLogForClient } from "@/lib/deliverable-service";
import { Card, Badge } from "@/components/ui";
import { TZ } from "@/lib/dates";

export default async function PortalHistoricoPage() {
  const client = await getCurrentClient();
  if (!client) redirect("/portal/login");

  const log = await listDecisionLogForClient(client.organizationId, client.clientId);

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Registro de decisões</p>
        <h1 className="mt-1 font-display text-3xl text-ink-950">Histórico</h1>
        <p className="mt-1 text-sm text-ink-500">
          Tudo que você já aprovou ou reprovou. Registro permanente e
          inalterável.
        </p>
      </div>

      {log.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">Nenhuma decisão registrada ainda.</p>
        </Card>
      ) : (
        <Card className="divide-y divide-ink-100 p-0">
          {log.map((entry) => (
            <div key={entry.id} className="flex items-start justify-between gap-4 p-5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink-900">
                  {entry.deliverableTitle}
                </p>
                {entry.comment && (
                  <p className="mt-0.5 text-sm text-ink-600">
                    “{entry.comment}”
                  </p>
                )}
                <p className="mt-1 text-xs text-ink-400">
                  {entry.decidedByName} ·{" "}
                  {new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ,
                    day: "2-digit",
                    month: "long",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  }).format(new Date(entry.createdAt))}
                </p>
              </div>
              <Badge color={entry.decision === "aprovado" ? "green" : "red"}>
                {entry.decision === "aprovado" ? "Aprovado" : "Reprovado"}
              </Badge>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
