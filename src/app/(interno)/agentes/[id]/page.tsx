import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAgentsUser } from "@/lib/agents/access";
import { getAgent } from "@/lib/agents/agent-service";
import { listModelOptions, listProviders } from "@/lib/agents/provider-service";
import type { AgentDTO } from "@/lib/agents/agent-service";
import { listTestMessages } from "@/lib/agents/conversation-service";
import { listRuns } from "@/lib/agents/run-service";
import { listSchedules } from "@/lib/agents/schedule-service";
import type { CurrentUser } from "@/lib/session";
import { listVisibleClients } from "@/lib/scope";
import { AgentAvatar } from "@/components/agent-avatar";
import { AgentForm } from "../agent-form";
import { ConversationChat } from "../conversation-chat";
import { clearTestAction, sendTestMessageAction } from "./actions";
import { getMemory } from "@/lib/agents/memory-service";
import { MemoryPanel } from "./memory-panel";
import { listActionLog } from "@/lib/agents/actions/log-service";
import { actionsEnabled } from "@/lib/agents/access";
import { ActionsLog } from "./actions-log";
import { RunLog } from "./run-log";
import { SchedulesPanel } from "./schedules-panel";

// As actions desta página chamam o provedor de IA, que pode levar dezenas de segundos.
export const maxDuration = 120;

const TABS = [
  { key: "configurar", label: "Configurar" },
  { key: "memoria", label: "Memória" },
  { key: "testar", label: "Testar" },
  { key: "agendamentos", label: "Agendamentos" },
  { key: "acoes", label: "Ações" },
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
  const user = await requireAgentsUser();
  const agent = await getAgent(user.id, id);
  if (!agent) notFound();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <AgentAvatar seed={agent.seed} color={agent.color} size={44} name={agent.name} status={agent.isActive ? "ativo" : "pausado"} />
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

      {tab === "configurar" && (await renderForm(user, agent))}
      {tab === "memoria" && (
        <MemoryPanel agentId={agent.id} initial={(await getMemory(agent.id)).content} hasTool={agent.tools.includes("memoria")} />
      )}
      {tab === "testar" && (
        <ConversationChat
          agentId={agent.id}
          agentName={agent.name}
          seed={agent.seed}
          color={agent.color}
          messages={await listTestMessages(user.id, agent.id)}
          send={sendTestMessageAction}
          clear={clearTestAction}
          intro="Conversa de teste. Sem ferramentas nem dados das plataformas."
          emptyText="Mande uma mensagem para testar o agente."
        />
      )}
      {tab === "agendamentos" && (
        <SchedulesPanel
          agentId={agent.id}
          schedules={await listSchedules(user.id, agent.id)}
          clients={(await listVisibleClients(user)).filter((c) => c.isActive).map((c) => ({ id: c.id, name: c.name }))}
        />
      )}
      {tab === "acoes" && (
        <ActionsLog agentId={agent.id} rows={await listActionLog(user.id, agent.id)} enabled={actionsEnabled()} />
      )}
      {tab === "log" && <RunLog runs={await listRuns(user.id, agent.id)} />}
    </div>
  );
}

async function renderForm(user: CurrentUser, agent: AgentDTO) {
  const providers = await listProviders(user.id);
  const initialModels = agent.providerId ? await listModelOptions(user.id, agent.providerId) : null;
  const clients = (await listVisibleClients(user)).filter((c) => c.isActive).map((c) => ({ id: c.id, name: c.name }));
  return <AgentForm agent={agent} providers={providers} initialModels={initialModels} clients={clients} />;
}
