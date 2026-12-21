import Image from "next/image";
import Link from "next/link";
import { getCurrentClient } from "@/lib/client-auth";
import { hasOnboarding } from "@/lib/onboarding-service";
import { portalLogoutAction } from "./actions";

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const client = await getCurrentClient();
  const showOnboarding = client ? await hasOnboarding(client.organizationId, client.clientId) : false;

  return (
    <div className="flex min-h-screen flex-col bg-paper">
      <header className="bg-brand-500">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <Image
            src="/brand/logo-horizontal-white.png"
            alt="Oxford Soluções Digitais"
            width={176}
            height={40}
            priority
            className="h-8 w-auto"
          />
          {client && (
            <div className="flex items-center gap-4">
              <span className="hidden text-sm text-white/80 sm:inline">
                {client.clientName}
              </span>
              <form action={portalLogoutAction}>
                <button className="text-sm font-medium text-white/70 hover:text-white">
                  Sair
                </button>
              </form>
            </div>
          )}
        </div>
        {client && (
          <nav className="mx-auto flex max-w-4xl gap-1 px-6">
            {showOnboarding && <PortalTab href="/portal/onboarding" label="Onboarding" />}
            <PortalTab href="/portal" label="Aprovações" />
            <PortalTab href="/portal/desempenho" label="Desempenho" />
            <PortalTab href="/portal/chamados" label="Chamados" />
            <PortalTab href="/portal/historico" label="Histórico" />
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-8">
        {children}
      </main>
    </div>
  );
}

function PortalTab({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="border-b-2 border-transparent px-3 py-2 text-sm font-medium text-white/70 transition-colors hover:text-white"
    >
      {label}
    </Link>
  );
}
