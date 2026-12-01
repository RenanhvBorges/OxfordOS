import { requireAgentsUser } from "@/lib/agents/access";
import { listProviders } from "@/lib/agents/provider-service";
import { ProvidersClient } from "./providers-client";

export default async function ProvedoresPage() {
  const user = await requireAgentsUser();
  const providers = await listProviders(user.id);
  return <ProvidersClient providers={providers} />;
}
