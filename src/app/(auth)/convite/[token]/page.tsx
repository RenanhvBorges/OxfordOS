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
      <Card className="p-7 text-center">
        <h2 className="mb-2 font-display text-2xl text-ink-950">
          Convite inválido
        </h2>
        <p className="text-sm text-ink-500">
          Este convite não existe, já foi utilizado ou expirou. Peça um novo
          convite ao administrador.
        </p>
      </Card>
    );
  }

  return (
    <Card className="p-7">
      <h2 className="mb-1 font-display text-3xl text-ink-950">
        Bem-vindo(a), {invite.name.split(" ")[0]}!
      </h2>
      <p className="mb-6 text-sm text-ink-500">
        Defina sua senha para ativar o acesso de <strong>{invite.email}</strong>.
      </p>
      <AcceptInviteForm token={token} />
    </Card>
  );
}
