import "server-only";
import { withTenant } from "@/lib/db/tenant";
import { customMetrics } from "@/db/schema";
import { and, asc, eq } from "drizzle-orm";
import { KPI_FORMATS, isFormulaVariable, type CustomMetricDef, type KpiFormat } from "./ads/kpis";
import { formulaVariables, parseFormula } from "./ads/formula";

/**
 * Métricas personalizadas (fórmulas). Valem para todos os clientes DA
 * ORGANIZAÇÃO (cada agência tem as suas). A organização vem explícita: do
 * colaborador no Modo Interno, do cliente logado no portal.
 */

export async function listCustomMetrics(organizationId: string): Promise<CustomMetricDef[]> {
  const rows = await withTenant(organizationId, (tx) =>
    tx
      .select()
      .from(customMetrics)
      .where(eq(customMetrics.organizationId, organizationId))
      .orderBy(asc(customMetrics.name)),
  );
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

export async function createCustomMetric(
  organizationId: string,
  input: CustomMetricInput,
  userId: string,
) {
  const [row] = await withTenant(organizationId, (tx) =>
    tx
      .insert(customMetrics)
      .values({
        organizationId,
        name: input.name.trim(),
        formula: input.formula.trim(),
        format: input.format,
        createdBy: userId,
      })
      .returning({ id: customMetrics.id }),
  );
  return row.id;
}

export async function updateCustomMetric(
  organizationId: string,
  id: string,
  input: CustomMetricInput,
) {
  await withTenant(organizationId, (tx) =>
    tx
      .update(customMetrics)
      .set({
        name: input.name.trim(),
        formula: input.formula.trim(),
        format: input.format,
        updatedAt: new Date(),
      })
      .where(and(eq(customMetrics.id, id), eq(customMetrics.organizationId, organizationId))),
  );
}

export async function deleteCustomMetric(organizationId: string, id: string) {
  await withTenant(organizationId, (tx) =>
    tx
      .delete(customMetrics)
      .where(and(eq(customMetrics.id, id), eq(customMetrics.organizationId, organizationId))),
  );
}
