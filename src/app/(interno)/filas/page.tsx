import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { areaOpenCounts } from "@/lib/task-service";
import { visibleAreasFor, taskScopeCondition } from "@/lib/scope";
import { Card } from "@/components/ui";
import { AREA_META } from "@/lib/tasks";
import { TASK_AREA, type TaskArea } from "@/db/schema";

// Eixo Área/Fila de trabalho (visão do operador/Head), escopada por cargo.
export default async function FilasPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const visible = visibleAreasFor(user);
  const areas: readonly TaskArea[] =
    visible === "all" ? TASK_AREA : visible;
  const counts = await areaOpenCounts(await taskScopeCondition(user));

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Filas de trabalho</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">Por área</h1>
        <p className="mt-1 text-sm text-ink-500">
          Tarefas abertas de cada área, independente do cliente.
        </p>
      </div>

      {areas.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            Você não tem filas de área atribuídas. Suas tarefas e as dos seus
            clientes ficam em{" "}
            <Link href="/" className="text-brand-600 hover:underline">
              Tarefas
            </Link>
            .
          </p>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {areas.map((area) => (
            <Link key={area} href={`/filas/${area}`}>
              <Card className="p-5 transition-all hover:-translate-y-0.5 hover:shadow-md">
                <p className="text-base font-semibold text-ink-800">
                  {AREA_META[area].label}
                </p>
                <p className="mt-1 text-sm text-ink-500">
                  {counts.get(area) ?? 0} aberta(s)
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
