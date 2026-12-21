import Image from "next/image";
import { getAgencyName } from "@/lib/agency";

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const agencyName = await getAgencyName();
  return (
    <main className="flex min-h-screen flex-col bg-brand-500 md:flex-row">
      {/* Painel de marca — Oxford Blue full-bleed com logo branco */}
      <section className="flex flex-col justify-between p-8 md:w-1/2 md:p-14">
        <Image
          src="/brand/logo-horizontal-white.png"
          alt="Oxford Soluções Digitais"
          width={248}
          height={56}
          priority
          className="h-12 w-auto"
        />
        <div className="hidden md:block">
          <p className="eyebrow text-white/60">Sistema operacional interno</p>
          <h1 className="mt-4 font-display text-5xl leading-tight text-white">
            A operação da {agencyName},
            <br />
            em um só lugar.
          </h1>
          <p className="mt-4 max-w-md text-white/70">
            Tarefas, projetos e aprovações — organizados por cargo e por
            cliente. Não é freela, é operação estruturada.
          </p>
        </div>
        <p className="mt-8 hidden text-sm text-white/50 md:block">
          OxfordOS · desenvolvido pela Oxford Soluções Digitais
        </p>
      </section>

      {/* Painel de conteúdo — superfície clara */}
      <section className="flex flex-1 items-center justify-center bg-paper p-6 md:rounded-l-[2rem]">
        <div className="w-full max-w-sm">{children}</div>
      </section>
    </main>
  );
}
