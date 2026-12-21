import { Card } from "@/components/ui";
import { getAgencyName } from "@/lib/agency";

// Sem login self-service: o acesso ao portal é sempre por um link gerado
// pelo time da agência (aba Clientes → "Copiar link de acesso") e entregue
// manualmente (WhatsApp etc). Não há formulário de e-mail aqui — nada é
// enviado pelo app, e um formulário desses não teria como provar que quem
// digitou o e-mail é o dono da caixa.
export default async function PortalLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>;
}) {
  const { erro } = await searchParams;
  const agencyName = await getAgencyName();

  return (
    <div className="mx-auto max-w-sm py-8">
      <h1 className="mb-1 font-display text-3xl text-ink-950">
        Portal do cliente
      </h1>
      <p className="mb-6 text-sm text-ink-500">
        Acompanhe e aprove suas entregas.
      </p>

      {erro === "link" && (
        <p className="mb-4 rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger">
          Esse link expirou ou já foi usado.
        </p>
      )}

      <Card className="p-6">
        <p className="text-sm text-ink-600">
          O acesso é feito por um link enviado pelo seu time responsável na{" "}
          {agencyName}. Se você ainda não recebeu ou o link expirou, peça um
          novo diretamente ao seu contato na {agencyName}.
        </p>
      </Card>
    </div>
  );
}
