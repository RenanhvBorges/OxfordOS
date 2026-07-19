import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { headAreasFor, isHead } from "@/lib/org";
import {
  listOpenSosForAreas,
  listAuditSample,
  listRecentAudits,
  sosThemeStats,
  sosOperatorStats,
} from "@/lib/head-service";
import { TASK_AREA, type TaskArea } from "@/db/schema";
import { AREA_META } from "@/lib/tasks";
import { HeadClient } from "./head-client";
import { Badge } from "@/components/ui";

export default async function HeadPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const isHeadUser = isHead(user.roleKeys);
  if (!isHeadUser && !user.isAdmin) redirect("/");

  // Admin supervisiona todas as áreas; Head, apenas as suas.
  const areas: TaskArea[] = user.isAdmin
    ? [...TASK_AREA]
    : headAreasFor(user.roleKeys);

  const [openSos, auditSample, recentAudits, themeStats, operatorStats] =
    await Promise.all([
      listOpenSosForAreas(areas),
      listAuditSample(areas),
      listRecentAudits(areas),
      sosThemeStats(areas),
      sosOperatorStats(areas),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Supervisão técnica</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">Painel do Head</h1>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {areas.map((a) => (
            <Badge key={a} color="brand">
              {AREA_META[a as TaskArea]?.label ?? a}
            </Badge>
          ))}
        </div>
      </div>

      <HeadClient
        openSos={openSos.map((s) => ({
          id: s.id,
          taskId: s.taskId,
          taskTitle: s.taskTitle,
          clientName: s.clientName,
          area: s.area,
          theme: s.theme,
          description: s.description,
          requesterName: s.requesterName,
          createdAt: s.createdAt.toISOString(),
        }))}
        auditSample={auditSample.map((t) => ({
          id: t.id,
          title: t.title,
          area: t.area,
          status: t.status,
          clientName: t.clientName,
          assigneeName: t.assigneeName,
        }))}
        recentAudits={recentAudits.map((a) => ({
          id: a.id,
          taskId: a.taskId,
          taskTitle: a.taskTitle,
          rating: a.rating,
          notes: a.notes,
          auditorName: a.auditorName,
          createdAt: a.createdAt.toISOString(),
        }))}
        themeStats={themeStats}
        operatorStats={operatorStats}
      />
    </div>
  );
}
