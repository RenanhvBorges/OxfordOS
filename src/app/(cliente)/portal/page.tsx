import { redirect } from "next/navigation";
import { getCurrentClient } from "@/lib/client-auth";
import { listDeliverablesForClient } from "@/lib/deliverable-service";
import { Card } from "@/components/ui";
import { ApprovalItem } from "./approval-client";

export default async function PortalHomePage() {
  const client = await getCurrentClient();
  if (!client) redirect("/portal/login");

  const pending = await listDeliverablesForClient(client.organizationId, client.clientId, [
    "pendente",
  ]);

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Aprovações pendentes</p>
        <h1 className="mt-1 font-display text-3xl text-ink-950">
          Olá, {client.name.split(" ")[0]}
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          {pending.length === 0
            ? "Nada aguardando sua aprovação no momento."
            : `Você tem ${pending.length} item(ns) para revisar.`}
        </p>
      </div>

      {pending.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            Tudo em dia. Quando houver uma entrega para aprovar, ela aparece
            aqui.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {pending.map((d) => (
            <ApprovalItem
              key={d.id}
              deliverable={{
                id: d.id,
                title: d.title,
                description: d.description,
                links: d.links.map((l) => ({ url: l.url, title: l.title })),
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
