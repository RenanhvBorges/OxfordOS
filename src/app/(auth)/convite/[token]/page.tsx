import { getValidInvitation } from "@/lib/invitations";
import { Card } from "@/components/ui";
import { AcceptInviteForm } from "./form";

export default async function AcceptInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invite = await getValidInvitation(token);

  if (!invite) {
    return (
      <Card className="p-6 text-center">
        <h2 className="mb-2 text-lg font-semibold">Convite inválido</h2>
        <p className="text-sm text-slate-500">
          Este convite não existe, já foi utilizado ou expirou. Peça um novo
          convite ao administrador.
        </p>
      </Card>
    );
  }

  return (
    <Card className="p-6">
      <h2 className="mb-1 text-lg font-semibold">Bem-vindo(a), {invite.name}!</h2>
      <p className="mb-5 text-sm text-slate-500">
        Defina sua senha para ativar o acesso de <strong>{invite.email}</strong>.
      </p>
      <AcceptInviteForm token={token} />
    </Card>
  );
}
