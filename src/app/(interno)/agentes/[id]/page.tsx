import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getAgent } from "@/lib/agents/agent-service";
import { listProviders } from "@/lib/agents/provider-service";
import { AgentForm } from "../agent-form";

const TABS = [{ key: "configurar", label: "Configurar" }] as const;

export default async function AgentePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const [agent, providers] = await Promise.all([getAgent(user.id, id), listProviders(user.id)]);
  if (!agent) notFound();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-semibold text-ink-900">{agent.name}</h2>
        <div className="flex gap-1">
          {TABS.map((t) => (
            <Link key={t.key} href={`/agentes/${agent.id}?aba=${t.key}`} className="rounded-lg bg-ink-100 px-3 py-1 text-sm font-medium text-ink-700">
              {t.label}
            </Link>
          ))}
        </div>
      </div>
      <AgentForm agent={agent} providers={providers} />
    </div>
  );
}
