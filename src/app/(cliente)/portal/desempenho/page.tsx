import { redirect } from "next/navigation";
import { getCurrentClient } from "@/lib/client-auth";
import { Card } from "@/components/ui";

export default async function PortalDesempenhoPage() {
  const client = await getCurrentClient();
  if (!client) redirect("/portal/login");

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Desempenho</p>
        <h1 className="mt-1 font-display text-3xl text-ink-950">
          Suas campanhas
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Métricas de performance das suas campanhas de tráfego.
        </p>
      </div>

      <Card className="p-10 text-center">
        <p className="text-sm text-ink-500">
          Os indicadores de Meta Ads e Google Ads chegam em breve — assim que a
          integração de dados for ativada para a sua conta.
        </p>
      </Card>
    </div>
  );
}
