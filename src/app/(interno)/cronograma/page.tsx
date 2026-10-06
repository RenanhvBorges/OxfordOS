import { redirect } from "next/navigation";

// O cronograma agora é uma visão da tela de Tarefas (/?visao=cronograma).
export default async function CronogramaRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    const val = Array.isArray(v) ? v[0] : v;
    if (val) next.set(k, val);
  }
  next.set("visao", "cronograma");
  redirect(`/?${next.toString()}`);
}
