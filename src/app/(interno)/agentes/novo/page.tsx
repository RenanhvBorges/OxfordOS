import { requireUser } from "@/lib/session";
import { listModelOptions, listProviders } from "@/lib/agents/provider-service";
import { randomColorKey, randomSeed } from "@/lib/agents/appearance";
import { AgentForm } from "../agent-form";

export default async function NovoAgentePage() {
  const user = await requireUser();
  const providers = await listProviders(user.id);
  const initialModels = providers[0] ? await listModelOptions(user.id, providers[0].id) : null;
  // Aparência sorteada aqui (servidor) para não divergir entre renderização e hidratação.
  const initialAppearance = { seed: randomSeed(), color: randomColorKey() };
  return <AgentForm providers={providers} initialModels={initialModels} initialAppearance={initialAppearance} />;
}
