import "server-only";
import { tenantDb } from "@/lib/tenant-context";
import { agentActionLog, aiAgents } from "@/db/schema";
import { and, desc, eq } from "drizzle-orm";

export interface ActionLogDTO {
  id: string;
  createdAt: string;
  origin: string;
  status: string;
  action: string;
  clientName: string | null;
  platform: string;
  objectType: string;
  objectId: string;
  objectName: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  error: string | null;
  triggeredByName: string | null;
  undoOfId: string | null;
  /** Pode ser desfeita (executada, não é reversão e ainda não foi desfeita). */
  undoable: boolean;
}

/** Log de ações do agente (só do dono). */
export async function listActionLog(ownerId: string, agentId: string, limit = 100): Promise<ActionLogDTO[]> {
  const rows = await tenantDb(async (tx, orgId) => {
    const [own] = await tx
      .select({ id: aiAgents.id })
      .from(aiAgents)
      .where(and(eq(aiAgents.id, agentId), eq(aiAgents.ownerId, ownerId), eq(aiAgents.organizationId, orgId)))
      .limit(1);
    if (!own) return [];
    return tx
      .select()
      .from(agentActionLog)
      .where(
        and(
          eq(agentActionLog.agentId, agentId),
          eq(agentActionLog.ownerUserId, ownerId),
          eq(agentActionLog.organizationId, orgId),
        ),
      )
      .orderBy(desc(agentActionLog.createdAt))
      .limit(limit);
  });
  const undone = new Set(rows.filter((r) => r.undoOfId && r.status === "executada").map((r) => r.undoOfId as string));
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    origin: r.origin,
    status: r.status,
    action: r.action,
    clientName: r.clientName,
    platform: r.platform,
    objectType: r.objectType,
    objectId: r.objectId,
    objectName: r.objectName,
    before: r.before,
    after: r.after,
    reason: r.reason,
    error: r.error,
    triggeredByName: r.triggeredByName,
    undoOfId: r.undoOfId,
    undoable: r.status === "executada" && r.origin !== "desfazer" && !undone.has(r.id),
  }));
}
