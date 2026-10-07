import "server-only";
import { db } from "@/db";
import { customMetrics } from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import { KPI_FORMATS, isFormulaVariable, type CustomMetricDef, type KpiFormat } from "./ads/kpis";
import { formulaVariables, parseFormula } from "./ads/formula";

/** Métricas personalizadas (fórmulas). Valem para todos os clientes. */

export async function listCustomMetrics(): Promise<CustomMetricDef[]> {
  const rows = await db.select().from(customMetrics).orderBy(asc(customMetrics.name));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    formula: r.formula,
    format: r.format as KpiFormat,
  }));
}

export interface CustomMetricInput {
  name: string;
  formula: string;
  format: string;
}

/** Valida nome, formato e fórmula (sintaxe e variáveis conhecidas). */
export function validateCustomMetric(input: CustomMetricInput): string | null {
  const name = input.name.trim();
  if (!name) return "Dê um nome à métrica.";
  if (name.length > 60) return "Nome muito longo (máx. 60 caracteres).";
  if (!KPI_FORMATS.some((f) => f.value === input.format)) return "Formato inválido.";
  try {
    const ast = parseFormula(input.formula);
    const vars = [...formulaVariables(ast)];
    if (vars.length === 0) return "A fórmula precisa usar pelo menos uma métrica.";
    const bad = vars.find((v) => !isFormulaVariable(v));
    if (bad) {
      return bad.startsWith("cm:")
        ? "Uma métrica personalizada não pode usar outra métrica personalizada."
        : `Variável desconhecida: {${bad}}.`;
    }
  } catch (err) {
    return err instanceof Error ? err.message : "Fórmula inválida.";
  }
  return null;
}

export async function createCustomMetric(input: CustomMetricInput, userId: string) {
  const [row] = await db
    .insert(customMetrics)
    .values({
      name: input.name.trim(),
      formula: input.formula.trim(),
      format: input.format,
      createdBy: userId,
    })
    .returning({ id: customMetrics.id });
  return row.id;
}

export async function updateCustomMetric(id: string, input: CustomMetricInput) {
  await db
    .update(customMetrics)
    .set({
      name: input.name.trim(),
      formula: input.formula.trim(),
      format: input.format,
      updatedAt: new Date(),
    })
    .where(eq(customMetrics.id, id));
}

export async function deleteCustomMetric(id: string) {
  await db.delete(customMetrics).where(eq(customMetrics.id, id));
}
