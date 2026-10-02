import { redirect } from "next/navigation";
import { getCurrentClient } from "@/lib/client-auth";
import { after } from "next/server";
import {
  buildPerformanceBlocks,
  refreshStaleIntegrations,
} from "@/lib/metrics-service";
import { Card } from "@/components/ui";
import { PerformanceDashboard } from "@/components/performance-dashboard";

// Folga para a coleta em segundo plano (after) terminar.
export const maxDuration = 60;

export default async function PortalDesempenhoPage() {
  const client = await getCurrentClient();
  if (!client) redirect("/portal/login");

  const blocks = await buildPerformanceBlocks(client.clientId);
  // Dados com mais de 3h: coleta de novo depois de responder (não atrasa a página).
  const clientId = client.clientId;
  after(() => refreshStaleIntegrations(clientId));

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Desempenho</p>
        <h1 className="mt-1 font-display text-3xl text-ink-950">
          Suas campanhas
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Métricas de performance das suas campanhas de tráfego.
        </p>
      </div>

      {blocks.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            Os indicadores das suas campanhas aparecem aqui assim que a
            integração for ativada para a sua conta.
          </p>
        </Card>
      ) : (
        <PerformanceDashboard blocks={blocks} audience="cliente" />
      )}
    </div>
  );
}
