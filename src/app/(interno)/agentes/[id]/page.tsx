import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getAgent } from "@/lib/agents/agent-service";
import { listProviders } from "@/lib/agents/provider-service";
import { listRuns, listTestMessages } from "@/lib/agents/run-service";
import { AgentForm } from "../agent-form";
import { TestChat } from "./test-chat";
import { RunLog } from "./run-log";

// As actions desta página chamam o provedor de IA, que pode levar dezenas de segundos.
export const maxDuration = 120;

const TABS = [
  { key: "configurar", label: "Configurar" },
  { key: "testar", label: "Testar" },
  { key: "log", label: "Log" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default async function AgentePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aba?: string }>;
}) {
  const [{ id }, { aba }] = await Promise.all([params, searchParams]);
  const tab: Tab = TABS.some((t) => t.key === aba) ? (aba as Tab) : "configurar";
  const user = await requireUser();
  const agent = await getAgent(user.id, id);
  if (!agent) notFound();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-semibold text-ink-900">{agent.name}</h2>
        <div className="flex gap-1">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={`/agentes/${agent.id}?aba=${t.key}`}
              className={`rounded-lg px-3 py-1 text-sm font-medium transition-colors ${
                t.key === tab ? "bg-ink-800 text-white" : "text-ink-600 hover:bg-ink-100"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </div>
      </div>

      {tab === "configurar" && <AgentForm agent={agent} providers={await listProviders(user.id)} />}
      {tab === "testar" && (
        <TestChat agentId={agent.id} agentName={agent.name} messages={await listTestMessages(user.id, agent.id)} />
      )}
      {tab === "log" && <RunLog runs={await listRuns(user.id, agent.id)} />}
    </div>
  );
}
