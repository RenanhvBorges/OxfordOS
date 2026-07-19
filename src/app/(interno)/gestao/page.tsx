import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, can } from "@/lib/session";
import { portfolioHealth, type HealthLight } from "@/lib/health-service";
import { Card, Badge } from "@/components/ui";

const LIGHT_META: Record<
  HealthLight,
  { label: string; dot: string; text: string; bg: string }
> = {
  verde: {
    label: "Saudável",
    dot: "bg-success",
    text: "text-success",
    bg: "bg-success-bg",
  },
  amarelo: {
    label: "Atenção",
    dot: "bg-warning",
    text: "text-warning",
    bg: "bg-warning-bg",
  },
  vermelho: {
    label: "Crítico",
    dot: "bg-danger",
    text: "text-danger",
    bg: "bg-danger-bg",
  },
};

export default async function GestaoPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const seesEmpresa =
    user.isAdmin ||
    can(user, "gestao.ver_empresa") ||
    can(user, "tarefas.ver_todas");
  const seesSetor = can(user, "gestao.ver_setor");

  if (!seesEmpresa && !seesSetor) redirect("/");

  // Setoriais (CFO/CMO/CSO) sem carteira operacional no MVP.
  if (!seesEmpresa) {
    return (
      <div className="space-y-6">
        <Header />
        <Card className="p-10 text-center">
          <p className="text-sm text-ink-500">
            Seu macro-setor ainda não tem indicadores operacionais no MVP. O
            semáforo de carteira é da operação (COO/CEO).
          </p>
        </Card>
      </div>
    );
  }

  const { clients, totals } = await portfolioHealth();

  return (
    <div className="space-y-6">
      <Header />

      {/* Resumo agregado */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Clientes" value={totals.clients} />
        <StatTile
          label="Críticos"
          value={totals.vermelho}
          tone={totals.vermelho > 0 ? "danger" : "muted"}
        />
        <StatTile
          label="Em atenção"
          value={totals.amarelo}
          tone={totals.amarelo > 0 ? "warning" : "muted"}
        />
        <StatTile label="Saudáveis" value={totals.verde} tone="success" />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatTile label="Tarefas abertas" value={totals.openTasks} small />
        <StatTile
          label="Tarefas atrasadas"
          value={totals.overdueTasks}
          tone={totals.overdueTasks > 0 ? "danger" : "muted"}
          small
        />
        <StatTile
          label="Aguardando cliente"
          value={totals.awaitingApproval}
          small
        />
      </div>

      {/* Carteira com semáforo */}
      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-ink-700">
            Carteira de clientes
          </h2>
          <Legend />
        </div>
        {clients.length === 0 ? (
          <p className="p-8 text-center text-sm text-ink-500">
            Nenhum cliente ativo.
          </p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {clients.map((c) => {
              const meta = LIGHT_META[c.light];
              return (
                <li key={c.clientId}>
                  <Link
                    href={`/clientes/${c.clientId}`}
                    className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-ink-50"
                  >
                    <span
                      className={`h-3 w-3 shrink-0 rounded-full ${meta.dot}`}
                      title={meta.label}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink-900">
                        {c.name}
                      </p>
                      <p className="truncate text-xs text-ink-500">
                        PM: {c.pmName ?? "— sem PM —"}
                      </p>
                    </div>
                    <div className="hidden gap-6 text-right sm:flex">
                      <Metric label="abertas" value={c.openCount} />
                      <Metric
                        label="atrasadas"
                        value={c.overdueCount}
                        danger={c.overdueCount > 0}
                      />
                      <Metric label="p/ cliente" value={c.awaitingApproval} />
                    </div>
                    <Badge
                      color={
                        c.light === "vermelho"
                          ? "red"
                          : c.light === "amarelo"
                            ? "amber"
                            : "green"
                      }
                    >
                      {meta.label}
                    </Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <p className="text-xs text-ink-400">
        Visão agregada. Clique em um cliente para o detalhe — o drill-down é
        deliberado, para não microgerenciar o time.
      </p>
    </div>
  );
}

function Header() {
  return (
    <div>
      <p className="eyebrow text-xs text-ink-400">Visão gerencial</p>
      <h1 className="mt-1 font-display text-4xl text-ink-950">Dashboard</h1>
      <p className="mt-1 text-sm text-ink-500">
        Saúde da operação por cliente, sem entrar no detalhe de execução.
      </p>
    </div>
  );
}

function StatTile({
  label,
  value,
  tone = "muted",
  small = false,
}: {
  label: string;
  value: number;
  tone?: "muted" | "success" | "warning" | "danger";
  small?: boolean;
}) {
  const toneCls = {
    muted: "text-ink-900",
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
  }[tone];
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-400">
        {label}
      </p>
      <p
        className={`mt-1 font-display tabular-nums ${small ? "text-2xl" : "text-3xl"} ${toneCls}`}
      >
        {value}
      </p>
    </Card>
  );
}

function Metric({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: number;
  danger?: boolean;
}) {
  return (
    <div className="w-16">
      <p
        className={`text-sm font-semibold tabular-nums ${danger ? "text-danger" : "text-ink-800"}`}
      >
        {value}
      </p>
      <p className="text-[11px] text-ink-400">{label}</p>
    </div>
  );
}

function Legend() {
  return (
    <div className="flex items-center gap-3 text-xs text-ink-500">
      <span className="flex items-center gap-1">
        <span className="h-2 w-2 rounded-full bg-success" /> ok
      </span>
      <span className="flex items-center gap-1">
        <span className="h-2 w-2 rounded-full bg-warning" /> atraso &lt; 3d
      </span>
      <span className="flex items-center gap-1">
        <span className="h-2 w-2 rounded-full bg-danger" /> atraso ≥ 3d / aprov.
        parada
      </span>
    </div>
  );
}
