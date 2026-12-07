import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { SideNav, type NavItem } from "@/components/nav";
import { getAgencyName } from "@/lib/agency";

// Guard: só admins acessam /admin/*.
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user?.isAdmin) redirect("/");
  const agencyName = await getAgencyName();

  const items: NavItem[] = [
    { href: "/admin/usuarios", label: "Colaboradores" },
    { href: "/admin/cargos", label: "Cargos e permissões" },
    { href: "/admin/onboarding", label: "Onboarding" },
    { href: "/admin/integracoes", label: "Integrações" },
    { href: "/admin/agencia", label: "Agência" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow text-xs text-ink-400">Configuração</p>
        <h1 className="mt-1 font-display text-4xl text-ink-950">
          Administração
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Gestão de colaboradores, cargos e integrações da {agencyName}.
        </p>
      </div>
      <div className="flex gap-8">
        <div className="w-48 shrink-0">
          <SideNav items={items} />
        </div>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
