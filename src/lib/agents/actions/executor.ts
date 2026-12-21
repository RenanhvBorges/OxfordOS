import "server-only";
import { withTenant, type TenantTx } from "@/lib/db/tenant";
import { log as logger } from "@/lib/log";
import { agentActionLog, clientIntegrations, type AgentActionStatus } from "@/db/schema";
import { and, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { isSampleMode } from "@/lib/ads";
import { resolveIntegrationCredential } from "@/lib/ads/credentials";
import { AdsApiError } from "@/lib/ads/types";
import { canAccessClient } from "@/lib/scope";
import { loadUserById } from "@/lib/session";
import { actionsEnabled } from "../flags";
import { parseLimits } from "../agent-service";
import type { ToolOutcome } from "../providers/types";
import type { AgentRow } from "../run-service";
import { OBJECT_TYPES, type ActionKey, type ObjectType } from "./catalog";
import { googleAdapter, isPlatformId, metaAdapter, type Adapter, type ObjectState, type Platform } from "./adapters";

/**
 * Executor das ações de escrita. Cada tentativa vira UMA linha no log imutável (executada,
 * simulada, recusada ou erro). As travas são conferidas AQUI, no código, dentro de uma
 * transação com trava por agente: duas ações simultâneas nunca passam juntas dos limites.
 *
 * Multi-tenant: tudo roda na organização do agente (execução) ou do usuário (desfazer),
 * com filtro explícito. A transação segura as travas durante a chamada à plataforma
 * (desenho original, PRD §12): é a exceção consciente à regra "sem API em transação".
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ActionContext {
  agent: AgentRow;
  runId: string;
  origin: "chat" | "agendada";
  triggeredByUserId: string | null;
  triggeredByName: string | null;
}

export interface ActionParams {
  clientId: string;
  clientName: string;
  platform: string;
  accountHint?: string;
  objectType: string;
  objectId: string;
  action: ActionKey;
  dailyBudget?: number;
  reason: string;
}

type Integration = typeof clientIntegrations.$inferSelect;

export async function openAdapter(integration: Integration): Promise<Adapter> {
  const credential = await resolveIntegrationCredential(integration);
  if (!credential) throw new AdsApiError("Plataforma não conectada — cadastre a credencial em Administração → Integrações.");
  return integration.platform === "meta_ads"
    ? metaAdapter(integration.externalAccountId, credential)
    : googleAdapter(integration.externalAccountId, credential);
}

/** Conta do cliente na plataforma (a única se houver uma; senão `accountHint` escolhe). */
export async function pickIntegration(
  orgId: string,
  clientId: string,
  platform: string,
  hint?: string,
): Promise<{ ok: true; integration: Integration } | { ok: false; error: string }> {
  if (platform !== "meta_ads" && platform !== "google_ads") return { ok: false, error: "Plataforma inválida (use meta_ads ou google_ads)." };
  const query = (t: TenantTx) =>
    t
      .select()
      .from(clientIntegrations)
      .where(
        and(
          eq(clientIntegrations.organizationId, orgId),
          eq(clientIntegrations.clientId, clientId),
          eq(clientIntegrations.platform, platform),
        ),
      );
  const all = (await withTenant(orgId, query)).filter((i) => i.status !== "pausada");
  if (all.length === 0) return { ok: false, error: "O cliente não tem conta ativa nesta plataforma." };
  const digits = (s: string) => s.replace(/\D/g, "");
  const found = hint ? all.filter((i) => digits(i.externalAccountId) === digits(hint)) : all;
  if (found.length === 1) return { ok: true, integration: found[0] };
  if (found.length === 0) return { ok: false, error: "Conta não encontrada entre as do cliente." };
  return { ok: false, error: `O cliente tem ${found.length} contas nesta plataforma: informe 'conta' (${found.map((i) => i.externalAccountId).join(", ")}).` };
}

const stateJson = (s: ObjectState) => ({ status: s.status, dailyBudget: s.dailyBudget, currency: s.currency });

function money(n: number | null, cur: string) {
  return n === null ? "—" : `${n.toFixed(2)} ${cur}`;
}

export async function runAgentAction(ctx: ActionContext, p: ActionParams): Promise<ToolOutcome> {
  const fail = (error: string): ToolOutcome => ({ ok: false, output: error });
  if (!actionsEnabled()) return fail("As ações nas plataformas estão desligadas.");
  if (isSampleMode()) return fail("O sistema está em modo de exemplo (ADS_MODE=sample): sem ações reais.");

  const { agent } = ctx;
  const limits = parseLimits(agent.limits).actions;
  if (!(agent.allowedActions ?? []).includes(p.action)) return fail("Este agente não tem essa ação habilitada.");
  if (!OBJECT_TYPES.includes(p.objectType as ObjectType)) return fail("Tipo de objeto inválido (campanha, conjunto ou anuncio).");
  const type = p.objectType as ObjectType;
  const reason = (p.reason ?? "").trim();
  if (!reason) return fail("Informe a justificativa (motivo) da ação.");
  if (reason.length > 500) return fail("Justificativa: até 500 caracteres.");

  const orgId = agent.organizationId;
  const picked = await pickIntegration(orgId, p.clientId, p.platform, p.accountHint);
  if (!picked.ok) return fail(picked.error);
  const integration = picked.integration;
  const platform = integration.platform as Platform;
  if (!isPlatformId(platform, type, p.objectId)) return fail("Identificador do objeto inválido (copie de plataforma_estado).");
  if (p.action === "orcamento") {
    if (typeof p.dailyBudget !== "number" || !Number.isFinite(p.dailyBudget) || p.dailyBudget <= 0 || p.dailyBudget > 1e9) {
      return fail("Informe 'novo_valor_diario' (número positivo, na moeda da conta).");
    }
    if (platform === "google_ads" && type !== "campanha") return fail("No Google Ads o orçamento é da campanha.");
    if (type === "anuncio") return fail("Anúncios não têm orçamento próprio.");
  }

  let adapter: Adapter;
  try {
    adapter = await openAdapter(integration);
  } catch (e) {
    return fail(e instanceof AdsApiError ? e.message : "Não foi possível conectar à plataforma.");
  }

  const base = {
    organizationId: orgId,
    agentId: agent.id,
    agentName: agent.name,
    runId: ctx.runId,
    origin: ctx.origin,
    ownerUserId: agent.ownerId,
    triggeredByUserId: ctx.triggeredByUserId,
    triggeredByName: ctx.triggeredByName,
    clientId: p.clientId,
    clientName: p.clientName,
    platform,
    accountId: adapter.accountId,
    objectType: type,
    objectId: p.objectId,
    action: p.action,
    reason,
  };

  return withTenant(orgId, async (tx): Promise<ToolOutcome> => {
    // Ordem fixa das travas (agente, depois objeto): evita impasse entre transações.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"act:" + agent.id}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`obj:${platform}:${adapter.accountId}:${p.objectId}`}))`);

    const log = async (status: AgentActionStatus, extra: { objectName?: string | null; before?: unknown; after?: unknown; error?: string | null }) => {
      const [row] = await tx
        .insert(agentActionLog)
        .values({ ...base, status, objectName: extra.objectName ?? null, before: extra.before ?? null, after: extra.after ?? null, error: extra.error ?? null })
        .returning({ id: agentActionLog.id });
      return row.id;
    };
    const refuse = async (msg: string, state?: ObjectState): Promise<ToolOutcome> => {
      await log("recusada", { objectName: state?.name, before: state ? stateJson(state) : null, error: msg });
      return fail(`Recusada: ${msg}`);
    };

    // Limites por execução e por dia (simuladas contam, para a simulação ser fiel).
    const counted = and(eq(agentActionLog.organizationId, orgId), eq(agentActionLog.agentId, agent.id), inArray(agentActionLog.status, ["pendente", "simulada"]), ne(agentActionLog.origin, "desfazer"));
    const [{ perRun }] = await tx.select({ perRun: sql<number>`count(*)::int` }).from(agentActionLog).where(and(counted, eq(agentActionLog.runId, ctx.runId)));
    if (perRun >= limits.maxActionsPerRun) return refuse(`limite de ${limits.maxActionsPerRun} ações por execução atingido.`);
    const [{ perDay }] = await tx
      .select({ perDay: sql<number>`count(*)::int` })
      .from(agentActionLog)
      .where(and(counted, gte(agentActionLog.createdAt, new Date(Date.now() - DAY_MS))));
    if (perDay >= limits.maxActionsPerDay) return refuse(`limite de ${limits.maxActionsPerDay} ações nas últimas 24h atingido.`);

    let before: ObjectState;
    try {
      before = await adapter.getState(type, p.objectId);
    } catch (e) {
      const msg = e instanceof AdsApiError ? e.message : "Falha ao ler o objeto.";
      await log("erro", { error: msg });
      return fail(msg);
    }

    // Regras por ação.
    let wantStatus: "ACTIVE" | "PAUSED" | null = null;
    let newBudget: number | null = null;
    if (p.action === "pausar") {
      if (before.status === "PAUSED") return refuse("já está pausado.", before);
      if (before.status !== "ACTIVE") return refuse(`só é possível pausar o que está ativo (status atual: ${before.status}).`, before);
      wantStatus = "PAUSED";
    } else if (p.action === "ativar") {
      if (before.status === "ACTIVE") return refuse("já está ativo.", before);
      if (before.status !== "PAUSED") return refuse(`só é possível ativar o que está pausado (status atual: ${before.status}).`, before);
      wantStatus = "ACTIVE";
    } else {
      if (before.dailyBudget === null) return refuse(`este objeto não tem orçamento diário editável (${before.budgetNote ?? "sem orçamento"}).`, before);
      newBudget = Math.round((p.dailyBudget as number) * 100) / 100;
      const pct = (Math.abs(newBudget - before.dailyBudget) / before.dailyBudget) * 100;
      if (newBudget === before.dailyBudget) return refuse("o orçamento já é esse valor.", before);
      if (pct > limits.maxBudgetChangePct) {
        return refuse(`variação de ${pct.toFixed(1)}% passa do limite de ${limits.maxBudgetChangePct}% por ação (atual: ${money(before.dailyBudget, before.currency)}).`, before);
      }
      const [recent] = await tx
        .select({ id: agentActionLog.id })
        .from(agentActionLog)
        .where(
          and(
            eq(agentActionLog.organizationId, orgId),
            eq(agentActionLog.platform, platform),
            eq(agentActionLog.accountId, adapter.accountId),
            eq(agentActionLog.objectId, p.objectId),
            eq(agentActionLog.action, "orcamento"),
            inArray(agentActionLog.status, ["pendente", "simulada"]),
            ne(agentActionLog.origin, "desfazer"),
            gte(agentActionLog.createdAt, new Date(Date.now() - DAY_MS)),
          ),
        )
        .orderBy(desc(agentActionLog.createdAt))
        .limit(1);
      if (recent) return refuse("este objeto já teve o orçamento alterado nas últimas 24h.", before);
    }

    const projected = stateJson({ ...before, status: wantStatus ?? before.status, dailyBudget: newBudget ?? before.dailyBudget });
    const label = `${p.objectType} "${before.name}" (${p.objectId})`;
    const what = wantStatus
      ? `status ${before.status} → ${wantStatus}`
      : `orçamento diário ${money(before.dailyBudget, before.currency)} → ${money(newBudget, before.currency)}`;

    if (limits.simulate) {
      const id = await log("simulada", { objectName: before.name, before: stateJson(before), after: projected });
      return { ok: true, output: `SIMULAÇÃO (nada foi enviado à plataforma): ${label}: ${what}. Registro ${id}. O PM desligou a simulação? Só ele pode, na configuração do agente.` };
    }

    // Intenção commitada ANTES de escrever (conexão própria): se a função cair ou o commit falhar depois
    // do envio, o log ainda mostra a tentativa, e ela já conta nas travas.
    await withTenant(
      orgId,
      (ind) => ind.insert(agentActionLog).values({ ...base, status: "pendente", objectName: before.name, before: stateJson(before), after: projected }),
      { independent: true },
    );
    try {
      if (wantStatus) await adapter.setStatus(before, wantStatus);
      else await adapter.setDailyBudget(before, newBudget as number);
    } catch (e) {
      const msg = e instanceof AdsApiError ? e.message : "Falha ao enviar a alteração.";
      if (!(e instanceof AdsApiError)) logger.error("[agentes] falha ao escrever na plataforma", { err: e });
      await log("erro", { objectName: before.name, before: stateJson(before), error: msg });
      return fail(`Não foi possível executar: ${msg}`);
    }

    // Confere o resultado lendo de novo (não confia só na resposta da escrita).
    let after: ObjectState | null = null;
    try {
      after = await adapter.getState(type, p.objectId);
    } catch {
      after = null;
    }
    const confirmed =
      after !== null && (wantStatus ? after.status === wantStatus : Math.abs((after.dailyBudget ?? -1) - (newBudget as number)) < 0.01);
    if (!confirmed) {
      const id = await log("erro", {
        objectName: before.name,
        before: stateJson(before),
        after: after ? stateJson(after) : null,
        error: "A plataforma aceitou a chamada, mas a leitura seguinte não mostra a mudança. Confira manualmente.",
      });
      return fail(`A alteração foi enviada, mas não consegui confirmar o resultado (registro ${id}). Confira na plataforma.`);
    }
    const id = await log("executada", { objectName: before.name, before: stateJson(before), after: stateJson(after as ObjectState) });
    return { ok: true, output: `Executada: ${label}: ${what}. Registro ${id}.` };
  });
}

// ---- Desfazer (só pessoas, pela interface) ----

export async function undoAgentAction(userId: string, logId: string): Promise<{ ok: boolean; error?: string; message?: string }> {
  if (!actionsEnabled()) return { ok: false, error: "As ações nas plataformas estão desligadas." };
  if (isSampleMode()) return { ok: false, error: "Modo de exemplo ativo." };
  const user = await loadUserById(userId);
  if (!user || !user.isActive) return { ok: false, error: "Sessão inválida." };
  const orgId = user.organizationId;
  const ofLog = (id: string) => and(eq(agentActionLog.id, id), eq(agentActionLog.organizationId, orgId));

  // Escopo conferido antes da transação (canAccessClient abre a própria); dentro dela
  // o registro é relido com trava e precisa continuar do mesmo dono e cliente.
  const [pre] = await withTenant(orgId, (tx) =>
    tx
      .select({
        ownerUserId: agentActionLog.ownerUserId,
        clientId: agentActionLog.clientId,
        platform: agentActionLog.platform,
        accountId: agentActionLog.accountId,
      })
      .from(agentActionLog)
      .where(ofLog(logId))
      .limit(1),
  );
  // Só o dono do agente; quem perdeu o acesso ao cliente também perde o desfazer.
  if (!pre || pre.ownerUserId !== user.id) return { ok: false, error: "Registro não encontrado." };
  if (!(await canAccessClient(user, pre.clientId))) return { ok: false, error: "Você não tem acesso a este cliente." };
  // Integração e credencial também antes: ler a credencial abre a própria transação.
  const picked = await pickIntegration(orgId, pre.clientId, pre.platform, pre.accountId);
  if (!picked.ok) return { ok: false, error: picked.error };
  let adapter: Adapter;
  try {
    adapter = await openAdapter(picked.integration);
  } catch (e) {
    return { ok: false, error: e instanceof AdsApiError ? e.message : "Não foi possível conectar à plataforma." };
  }

  return withTenant(orgId, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"undo:" + logId}))`);
    const [row] = await tx.select().from(agentActionLog).where(ofLog(logId)).limit(1);
    if (
      !row ||
      row.ownerUserId !== user.id ||
      row.clientId !== pre.clientId ||
      row.platform !== pre.platform ||
      row.accountId !== pre.accountId
    ) {
      return { ok: false, error: "Registro não encontrado." };
    }
    // Mesma trava de objeto do executor: o desfazer não corre junto com uma ação do agente no mesmo objeto.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`obj:${row.platform}:${row.accountId}:${row.objectId}`}))`);
    if (row.status !== "executada" || row.origin === "desfazer") return { ok: false, error: "Só ações executadas podem ser desfeitas." };
    const [done] = await tx
      .select({ id: agentActionLog.id })
      .from(agentActionLog)
      .where(
        and(
          eq(agentActionLog.organizationId, orgId),
          eq(agentActionLog.undoOfId, row.id),
          eq(agentActionLog.status, "executada"),
        ),
      )
      .limit(1);
    if (done) return { ok: false, error: "Esta ação já foi desfeita." };

    const before = row.before as { status?: string; dailyBudget?: number | null } | null;
    const after = row.after as { status?: string; dailyBudget?: number | null } | null;
    if (!before || !after) return { ok: false, error: "Registro sem valores para desfazer." };

    let current: ObjectState;
    try {
      current = await adapter.getState(row.objectType as ObjectType, row.objectId);
    } catch (e) {
      return { ok: false, error: e instanceof AdsApiError ? e.message : "Falha ao ler o objeto na plataforma." };
    }

    const base = {
      organizationId: orgId,
      agentId: row.agentId,
      agentName: row.agentName,
      runId: null,
      origin: "desfazer",
      ownerUserId: row.ownerUserId,
      triggeredByUserId: user.id,
      triggeredByName: user.name,
      clientId: row.clientId,
      clientName: row.clientName,
      platform: row.platform,
      accountId: row.accountId,
      objectType: row.objectType,
      objectId: row.objectId,
      objectName: current.name,
      action: row.action,
      reason: `Desfazer o registro ${row.id}`,
      undoOfId: row.id,
    };
    const refuse = async (msg: string) => {
      await tx.insert(agentActionLog).values({ ...base, status: "recusada", before: stateJson(current), error: msg });
      return { ok: false, error: msg };
    };

    // Só desfaz se o objeto ainda está como a ação o deixou (senão alguém mudou depois).
    const isBudget = row.action === "orcamento";
    const unchanged = isBudget
      ? current.dailyBudget !== null && Math.abs(current.dailyBudget - (after.dailyBudget ?? -1)) < 0.01
      : current.status === after.status;
    if (!unchanged) return refuse("o objeto mudou depois da ação (outra pessoa ou ação); confira na plataforma antes de reverter.");

    try {
      if (isBudget) {
        if (typeof before.dailyBudget !== "number") return refuse("valor anterior desconhecido.");
        await adapter.setDailyBudget(current, before.dailyBudget);
      } else {
        if (before.status !== "ACTIVE" && before.status !== "PAUSED") return refuse("status anterior não reversível.");
        await adapter.setStatus(current, before.status);
      }
    } catch (e) {
      const msg = e instanceof AdsApiError ? e.message : "Falha ao enviar a reversão.";
      await tx.insert(agentActionLog).values({ ...base, status: "erro", before: stateJson(current), error: msg });
      return { ok: false, error: msg };
    }
    let result: ObjectState | null = null;
    try {
      result = await adapter.getState(row.objectType as ObjectType, row.objectId);
    } catch {
      result = null;
    }
    const ok = result !== null && (isBudget ? Math.abs((result.dailyBudget ?? -1) - (before.dailyBudget as number)) < 0.01 : result.status === before.status);
    await tx.insert(agentActionLog).values({
      ...base,
      status: ok ? "executada" : "erro",
      before: stateJson(current),
      after: result ? stateJson(result) : null,
      error: ok ? null : "A reversão foi enviada, mas a leitura seguinte não confirma. Confira na plataforma.",
    });
    return ok ? { ok: true, message: "Ação desfeita." } : { ok: false, error: "Reversão enviada, mas não confirmada. Confira na plataforma." };
  });
}
