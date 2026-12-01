import Link from "next/link";
import { requireUser } from "@/lib/session";
import { listAgents } from "@/lib/agents/agent-service";
import { listProviders } from "@/lib/agents/provider-service";
import { PROVIDER_LABEL } from "@/lib/agents/meta";
import { fmtRelative } from "@/lib/format";
import { Badge, Card } from "@/components/ui";

export default async function AgentesPage() {
  const user = await requireUser();
  const [agents, providers] = await Promise.all([listAgents(user.id), listProviders(user.id)]);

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
          {agents.map((a) => (
            <Link key={a.id} href={`/agentes/${a.id}`}>
              <Card className="h-full p-5 transition-colors hover:border-brand-500">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-ink-900">{a.name}</h2>
                  {a.isActive ? <Badge color="green">Ativo</Badge> : <Badge>Pausado</Badge>}
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-ink-600">{a.instructions}</p>
                <p className="mt-3 text-xs text-ink-500">
                  {a.providerKind ? PROVIDER_LABEL[a.providerKind] : "Sem chave de IA"} ·{" "}
                  <span className="font-mono">{a.model}</span> · editado {fmtRelative(a.updatedAt)}
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
