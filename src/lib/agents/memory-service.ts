import "server-only";
import { agentMemories } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { tenantDb } from "@/lib/tenant-context";
import { MAX_MEMORY_CHARS } from "./doc-paths";

/** Memória própria do agente. O chamador valida que o agente é do usuário (ou é o próprio agente). */

export async function getMemory(agentId: string): Promise<{ content: string; version: number }> {
  const [r] = await tenantDb((tx, orgId) =>
    tx
      .select()
      .from(agentMemories)
      .where(and(eq(agentMemories.agentId, agentId), eq(agentMemories.organizationId, orgId)))
      .limit(1),
  );
  return { content: r?.content ?? "", version: r?.version ?? 0 };
}

export async function saveMemory(
  agentId: string,
  content: string,
  expectedVersion?: number | null,
): Promise<{ ok: true; version: number } | { ok: false; error: string }> {
  if (content.length > MAX_MEMORY_CHARS) {
    return { ok: false, error: `Memória acima do limite de ${MAX_MEMORY_CHARS} caracteres. Resuma antes de gravar.` };
  }
  return tenantDb(async (tx, orgId) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"mem:" + agentId}))`);
    const [cur] = await tx
      .select()
      .from(agentMemories)
      .where(and(eq(agentMemories.agentId, agentId), eq(agentMemories.organizationId, orgId)))
      .limit(1);
    if (expectedVersion != null && (cur?.version ?? 0) !== expectedVersion) {
      return { ok: false as const, error: "A memória foi alterada por outra execução. Releia antes de gravar." };
    }
    const version = (cur?.version ?? 0) + 1;
    await tx
      .insert(agentMemories)
      .values({ organizationId: orgId, agentId, content, version })
      .onConflictDoUpdate({
        target: agentMemories.agentId,
        set: { content, version, updatedAt: new Date() },
        // Nunca sobrescreve memória de agente de outra organização.
        setWhere: eq(agentMemories.organizationId, orgId),
      });
    return { ok: true as const, version };
  });
}
