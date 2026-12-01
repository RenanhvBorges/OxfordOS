import { requireUser } from "@/lib/session";
import { listProviders } from "@/lib/agents/provider-service";
import { ProvidersClient } from "./providers-client";

export default async function ProvedoresPage() {
  const user = await requireUser();
  const providers = await listProviders(user.id);
  return <ProvidersClient providers={providers} />;
}
