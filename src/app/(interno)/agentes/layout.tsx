import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { canUseAgents } from "@/lib/agents/access";
import { AgentsTabs } from "./agents-tabs";

// Módulo de agentes de IA (PRD §12). Desligado ou sem permissão → 404.
export default async function AgentesLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!canUseAgents(user)) notFound();
  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Inteligência artificial</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">Agentes</h1>
        <p className="mt-1 text-sm text-ink-500">
          Seus agentes pessoais. Só você vê e configura os agentes e as chaves que cadastrar.
        </p>
      </div>
      <AgentsTabs />
      {children}
    </div>
  );
}
