import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { listMessages, markChatRead } from "@/lib/chat-service";
import { withTenant } from "@/lib/db/tenant";
import { clients } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { listCallableAgents, listTypingAgents } from "@/lib/agents/team-chat-service";
import { ChatPanel } from "./chat-panel";

// O @agente responde em segundo plano (after) e pode levar dezenas de segundos.
export const maxDuration = 120;

export default async function ChatClientPage({
  params,
}: {
  params: Promise<{ clientId: string }>;
}) {
  const { clientId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // Escopo por cargo: fora dos seus clientes o chat "não existe".
  if (!(await canAccessClient(user, clientId))) notFound();

  const orgId = user.organizationId;
  const [client] = await withTenant(orgId, (tx) =>
    tx
      .select({ name: clients.name, isActive: clients.isActive })
      .from(clients)
      .where(and(eq(clients.id, clientId), eq(clients.organizationId, orgId)))
      .limit(1),
  );
  if (!client) notFound();

  const [messages, callableAgents, typing] = await Promise.all([
    listMessages(user, clientId),
    client.isActive ? listCallableAgents(user, clientId) : Promise.resolve([]),
    listTypingAgents(user, clientId),
  ]);
  await markChatRead(user, clientId);

  return (
    <ChatPanel
      key={clientId}
      clientId={clientId}
      clientName={client.name}
      readOnly={!client.isActive}
      initialMessages={messages}
      callableAgents={callableAgents}
      initialTyping={typing}
      currentUserId={user.id}
      isAdmin={user.isAdmin}
    />
  );
}
