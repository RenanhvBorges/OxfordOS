import { getCurrentUser } from "@/lib/session";
import { Card, Badge } from "@/components/ui";

// Home = dashboard universal "Minhas Tarefas" (Princípio de design 3).
// O board de tarefas em si é a Fase 1; aqui fica o esqueleto + resumo do
// usuário, para validar a fundação (auth + cargos + permissões).
export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Minhas Tarefas</h1>
        <p className="text-sm text-slate-500">
          Olá, {user.name.split(" ")[0]}. Este é o seu painel pessoal.
        </p>
      </div>

      <Card className="p-6">
        <p className="text-sm text-slate-500">
          O board de tarefas (método 5W2H) chega na Fase 1. Por enquanto, a
          fundação de acesso está ativa.
        </p>
      </Card>

      <Card className="p-6">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">
          Seus cargos
        </h2>
        {user.roleKeys.length === 0 ? (
          <p className="text-sm text-slate-500">
            Nenhum cargo atribuído ainda.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {user.roleKeys.map((key) => (
              <Badge key={key} color="slate">
                {key}
              </Badge>
            ))}
          </div>
        )}
        <p className="mt-4 text-xs text-slate-400">
          {user.isAdmin
            ? "Como admin, você tem acesso total ao sistema."
            : `${user.permissions.size} permissões efetivas.`}
        </p>
      </Card>
    </div>
  );
}
