"use server";

import { getCurrentUser, can } from "@/lib/session";
import { canAccessClient } from "@/lib/scope";
import { fetchCustomRangeBlocks, type PerformanceBlock } from "@/lib/metrics-service";
import { validateRange, type DateRange } from "@/lib/ads/types";
import { toLocalDay } from "@/lib/dates";

export type CustomRangeResult = {
  ok: boolean;
  error?: string;
  blocks?: PerformanceBlock[];
};

/** Dados de um intervalo de datas personalizado do dashboard interno do cliente. */
export async function loadCustomPerformanceAction(
  clientId: string,
  range: DateRange,
): Promise<CustomRangeResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Não autenticado." };
  if (!(can(user, "performance.ver_cliente") || can(user, "performance.ver_carteira"))) {
    return { ok: false, error: "Sem permissão para ver a performance." };
  }
  if (!(await canAccessClient(user, clientId))) {
    return { ok: false, error: "Cliente não encontrado." };
  }
  const invalid = validateRange(
    { since: String(range?.since ?? ""), until: String(range?.until ?? "") },
    toLocalDay(new Date()),
  );
  if (invalid) return { ok: false, error: invalid };

  const blocks = await fetchCustomRangeBlocks(user.organizationId, clientId, {
    since: range.since,
    until: range.until,
  });
  return { ok: true, blocks };
}
