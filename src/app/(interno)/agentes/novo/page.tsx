import { requireUser } from "@/lib/session";
import { listProviders } from "@/lib/agents/provider-service";
import { AgentForm } from "../agent-form";

export default async function NovoAgentePage() {
  const user = await requireUser();
  const providers = await listProviders(user.id);
  return <AgentForm providers={providers} />;
}
