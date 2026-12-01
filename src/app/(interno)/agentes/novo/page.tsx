import { requireUser } from "@/lib/session";
import { listModelOptions, listProviders } from "@/lib/agents/provider-service";
import { AgentForm } from "../agent-form";

export default async function NovoAgentePage() {
  const user = await requireUser();
  const providers = await listProviders(user.id);
  const initialModels = providers[0] ? await listModelOptions(user.id, providers[0].id) : null;
  return <AgentForm providers={providers} initialModels={initialModels} />;
}
