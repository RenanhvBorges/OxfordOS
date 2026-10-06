"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { clientMonthlyResults, clientResultsBaseline } from "@/db/schema";
import { requireAdmin } from "@/lib/session";
import { and, eq } from "drizzle-orm";
import type { ClientActionResult } from "../actions";

// Resultados manuais: só o admin do sistema lança e edita.

/** Aceita "1.234,56", "1234.56" ou "1234". Vazio → null. */
function parseNumber(raw: FormDataEntryValue | null): number | null {
  let s = String(raw ?? "").trim().replace(/[R$\s]/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

export async function saveBaselineAction(
  clientId: string,
  formData: FormData,
): Promise<ClientActionResult> {
  const user = await requireAdmin();
  const contractStartDate = String(formData.get("contractStartDate") ?? "").trim() || null;
  const dailySpend = parseNumber(formData.get("dailySpend"));
  const dailyOrders = parseNumber(formData.get("dailyOrders"));
  const avgTicket = parseNumber(formData.get("avgTicket"));
  const notes = String(formData.get("notes") ?? "").trim() || null;
  if ([dailySpend, dailyOrders, avgTicket].some((n) => Number.isNaN(n))) {
    return { ok: false, error: "Valores numéricos inválidos." };
  }
  if (contractStartDate && !/^\d{4}-\d{2}-\d{2}$/.test(contractStartDate)) {
    return { ok: false, error: "Data de início inválida." };
  }

  const values = {
    contractStartDate,
    dailySpend,
    dailyOrders,
    avgTicket,
    notes,
    updatedBy: user.id,
    updatedAt: new Date(),
  };
  await db
    .insert(clientResultsBaseline)
    .values({ clientId, ...values })
    .onConflictDoUpdate({ target: clientResultsBaseline.clientId, set: values });
  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: "Linha de base salva." };
}

/** Cria ou substitui o lançamento do mês (um por mês). */
export async function saveMonthAction(
  clientId: string,
  formData: FormData,
): Promise<ClientActionResult> {
  const user = await requireAdmin();
  const monthRaw = String(formData.get("month") ?? "").trim(); // YYYY-MM
  if (!/^\d{4}-\d{2}$/.test(monthRaw)) {
    return { ok: false, error: "Informe o mês." };
  }
  const adSpend = parseNumber(formData.get("adSpend"));
  const orders = parseNumber(formData.get("orders"));
  const revenue = parseNumber(formData.get("revenue"));
  if (adSpend == null || orders == null || revenue == null) {
    return { ok: false, error: "Investimento, vendas e faturamento são obrigatórios." };
  }
  if ([adSpend, orders, revenue].some((n) => Number.isNaN(n)) || !Number.isInteger(orders)) {
    return { ok: false, error: "Valores numéricos inválidos (vendas deve ser inteiro)." };
  }
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const month = `${monthRaw}-01`;

  const values = { adSpend, orders, revenue, notes, updatedBy: user.id, updatedAt: new Date() };
  await db
    .insert(clientMonthlyResults)
    .values({ clientId, month, ...values })
    .onConflictDoUpdate({
      target: [clientMonthlyResults.clientId, clientMonthlyResults.month],
      set: values,
    });
  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: "Mês salvo." };
}

export async function deleteMonthAction(
  clientId: string,
  id: string,
): Promise<ClientActionResult> {
  await requireAdmin();
  await db
    .delete(clientMonthlyResults)
    .where(and(eq(clientMonthlyResults.id, id), eq(clientMonthlyResults.clientId, clientId)));
  revalidatePath(`/clientes/${clientId}`);
  return { ok: true, message: "Mês removido." };
}
