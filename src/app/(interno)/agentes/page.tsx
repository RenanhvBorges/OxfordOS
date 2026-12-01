import Link from "next/link";
import { requireAgentsUser } from "@/lib/agents/access";
import { getAgentStats, listAgents } from "@/lib/agents/agent-service";
import { listProviders } from "@/lib/agents/provider-service";
import { PROVIDER_LABEL } from "@/lib/agents/meta";
import { colorByKey } from "@/lib/agents/appearance";
import { fmtUntil } from "@/lib/agents/schedule-format";
import { fmtRelative } from "@/lib/format";
import { AgentAvatar } from "@/components/agent-avatar";
import { Badge, Card } from "@/components/ui";

export default async function AgentesPage() {
  const user = await requireAgentsUser();
  const [agents, providers, stats] = await Promise.all([
    listAgents(user.id),
    listProviders(user.id),
    getAgentStats(user.id),
  ]);

  return (
    <div className="space-y-4">
      {providers.length === 0 && (
        <div className="rounded-lg bg-warning-bg px-4 py-3 text-sm text-warning">
          Para um agente funcionar, cadastre antes uma chave em{" "}
          <Link href="/agentes/provedores" className="font-medium underline">
            Chaves de IA
          </Link>
          .
        </div>
      )}
      <div className="flex justify-end">
        <Link
          href="/agentes/novo"
          className="inline-flex h-10 items-center rounded-lg bg-brand-500 px-4 text-sm font-medium text-white hover:bg-brand-600"
        >
          Novo agente
        </Link>
      </div>
      {agents.length === 0 ? (
        <Card className="p-8 text-center text-sm text-ink-500">Você ainda não criou agentes.</Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {agents.map((a) => {
            const st = stats.get(a.id);
            const { main } = colorByKey(a.color);
            return (
              <Link key={a.id} href={`/agentes/${a.id}`}>
                <Card className="relative h-full overflow-hidden p-5 pt-6 transition-shadow hover:shadow-md">
                  <div className="absolute inset-x-0 top-0 h-1.5" style={{ background: main }} aria-hidden="true" />
                  <div className="flex items-start gap-4">
                    <AgentAvatar seed={a.seed} color={a.color} size={56} name={a.name} status={a.isActive ? "ativo" : "pausado"} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="truncate font-semibold text-ink-900">{a.name}</h2>
                        {a.isActive ? <Badge color="green">Ativo</Badge> : <Badge>Pausado</Badge>}
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm text-ink-600">{a.instructions}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-ink-500">
                    {a.providerKind ? PROVIDER_LABEL[a.providerKind] : "Sem chave de IA"} ·{" "}
                    <span className="font-mono">{a.model}</span>
                  </p>
                  <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-ink-100 pt-3 text-xs">
                    <div>
                      <dt className="text-ink-400">Última execução</dt>
                      <dd className="mt-0.5 font-medium text-ink-800">
                        {st?.lastRunAt ? (
                          <>
                            {fmtRelative(st.lastRunAt)}
                            {st.lastRunStatus === "erro" && <span className="text-danger"> · erro</span>}
                          </>
                        ) : (
                          "nunca"
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-400">Próxima agendada</dt>
                      <dd className="mt-0.5 font-medium text-ink-800">
                        {st?.nextRunAt ? fmtUntil(st.nextRunAt) : st?.schedules ? "pausada" : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-400">Últimos 7 dias</dt>
                      <dd className="mt-0.5 font-medium text-ink-800">{st?.runs7d ?? 0} execuções</dd>
                    </div>
                  </dl>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
