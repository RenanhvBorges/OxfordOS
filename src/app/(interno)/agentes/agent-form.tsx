"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label } from "@/components/ui";
import { DEFAULT_MODEL, MAX_INSTRUCTIONS } from "@/lib/agents/meta";
import type { AgentDTO } from "@/lib/agents/agent-service";
import type { ProviderDTO } from "@/lib/agents/provider-service";
import { createAgentAction, deleteAgentAction, updateAgentAction } from "./actions";

type Msg = { ok: boolean; text: string } | null;

const textareaCls =
  "w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

export function AgentForm({ agent, providers }: { agent?: AgentDTO; providers: ProviderDTO[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [providerId, setProviderId] = useState(agent?.providerId ?? providers[0]?.id ?? "");
  const [model, setModel] = useState(
    agent?.model ?? (providers[0] ? DEFAULT_MODEL[providers[0].provider] : ""),
  );

  function onProviderChange(id: string) {
    setProviderId(id);
    const p = providers.find((x) => x.id === id);
    // Sugere o modelo padrão só se o campo ainda estiver com outra sugestão padrão.
    if (p && (!model || Object.values(DEFAULT_MODEL).includes(model))) setModel(DEFAULT_MODEL[p.provider]);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const input = {
      name: String(data.get("name") ?? ""),
      instructions: String(data.get("instructions") ?? ""),
      personality: String(data.get("personality") ?? ""),
      providerId,
      model,
      maxRunsPerDay: String(data.get("maxRunsPerDay") ?? ""),
      isActive: data.get("isActive") === "on",
    };
    setMsg(null);
    startTransition(async () => {
      const res = agent ? await updateAgentAction(agent.id, input) : await createAgentAction(input);
      if (!res.ok) return setMsg({ ok: false, text: res.error ?? "" });
      if (!agent && res.id) router.push(`/agentes/${res.id}?aba=testar`);
      else setMsg({ ok: true, text: res.message ?? "Salvo." });
    });
  }

  function remove() {
    if (!agent || !confirm(`Excluir o agente "${agent.name}"? O log dele também será apagado.`)) return;
    startTransition(async () => {
      const res = await deleteAgentAction(agent.id);
      if (res.ok) router.push("/agentes");
      else setMsg({ ok: false, text: res.error ?? "" });
    });
  }

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Label htmlFor="name">Nome</Label>
            <Input id="name" name="name" required maxLength={80} defaultValue={agent?.name} placeholder="Ex: Analista de campanhas" />
          </div>
          <div className="flex items-end gap-2 pb-2">
            <input id="isActive" name="isActive" type="checkbox" defaultChecked={agent?.isActive ?? true} />
            <label htmlFor="isActive" className="text-sm text-ink-700">Ativo</label>
          </div>
        </div>

        <div>
          <Label htmlFor="instructions">Instruções (prompt)</Label>
          <textarea
            id="instructions"
            name="instructions"
            required
            rows={8}
            maxLength={MAX_INSTRUCTIONS}
            defaultValue={agent?.instructions}
            className={textareaCls}
            placeholder="O que o agente faz, como deve trabalhar, o que nunca deve fazer..."
          />
        </div>

        <div>
          <Label htmlFor="personality">Personalidade (opcional)</Label>
          <textarea
            id="personality"
            name="personality"
            rows={3}
            maxLength={MAX_INSTRUCTIONS}
            defaultValue={agent?.personality ?? ""}
            className={textareaCls}
            placeholder="Tom de voz, nível de detalhe, formato das respostas..."
          />
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <Label htmlFor="providerId">Chave de IA</Label>
            <select
              id="providerId"
              value={providerId}
              onChange={(e) => onProviderChange(e.target.value)}
              className="h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm"
            >
              <option value="">— sem chave —</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="model">Modelo</Label>
            <Input id="model" value={model} onChange={(e) => setModel(e.target.value)} required maxLength={100} className="font-mono" />
          </div>
          <div>
            <Label htmlFor="maxRunsPerDay">Limite de execuções/dia</Label>
            <Input
              id="maxRunsPerDay"
              name="maxRunsPerDay"
              type="number"
              min={1}
              max={10000}
              defaultValue={agent?.limits.maxRunsPerDay ?? ""}
              placeholder="Sem limite"
            />
          </div>
        </div>
        <p className="text-xs text-ink-500">
          Ações nas plataformas de anúncio e suas travas entram numa próxima etapa. Por enquanto o
          agente só conversa (aba Testar).
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Salvando..." : agent ? "Salvar alterações" : "Criar agente"}
          </Button>
          {agent && (
            <Button type="button" variant="ghost" disabled={pending} onClick={remove}>
              Excluir agente
            </Button>
          )}
          {msg && <p className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
        </div>
      </form>
    </Card>
  );
}
