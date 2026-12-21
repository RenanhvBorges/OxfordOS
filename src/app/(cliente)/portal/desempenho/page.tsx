import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { clients } from "@/db/schema";
import { withTenant } from "@/lib/db/tenant";
import { getCurrentClient } from "@/lib/client-auth";
import { buildPerformanceBlocks } from "@/lib/metrics-service";
import { resolveDashboardConfig } from "@/lib/ads/kpis";
import { listCustomMetrics } from "@/lib/custom-metrics";
import { redactForClient } from "@/lib/ads/combine";
import { Card } from "@/components/ui";
import { PerformanceDashboard } from "@/components/performance-dashboard";
import { loadCustomPerformanceAction } from "../actions";

/**
 * Dashboard do cliente: ESPELHO do dashboard que o PM monta (mesmos KPIs,
 * mesmos gráficos, mesma aba Geral) — PM e cliente sempre olham os mesmos
 * números. Só muda o que é interno: mensagens de erro das integrações nunca
 * chegam ao navegador do cliente.
 */
export default async function PortalDesempenhoPage() {
  const client = await getCurrentClient();
  if (!client) redirect("/portal/login");

  const [blocks, [row], allMetrics] = await Promise.all([
    buildPerformanceBlocks(client.organizationId, client.clientId),
    withTenant(client.organizationId, (tx) =>
      tx
        .select({ dashboardConfig: clients.dashboardConfig })
        .from(clients)
        .where(
          and(eq(clients.id, client.clientId), eq(clients.organizationId, client.organizationId)),
        )
        .limit(1),
    ),
    listCustomMetrics(client.organizationId),
  ]);
  const cfg = resolveDashboardConfig(row?.dashboardConfig);
  // Só as fórmulas que este dashboard usa vão para o navegador do cliente.
  const used = new Set([...cfg.kpis, ...cfg.charts.map((c) => c.kpi)]);
  const customMetrics = allMetrics.filter((m) => used.has(`cm:${m.id}`));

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
        <PerformanceDashboard
          blocks={redactForClient(blocks)}
          audience="cliente"
          kpis={cfg.customKpis ? cfg.kpis : undefined}
          charts={cfg.charts}
          loadCustom={loadCustomPerformanceAction}
          customMetrics={customMetrics}
        />
      )}
    </div>
  );
}
