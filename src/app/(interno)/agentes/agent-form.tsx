"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label } from "@/components/ui";
import { DEFAULT_MODEL, MAX_INSTRUCTIONS } from "@/lib/agents/meta";
import type { AgentDTO } from "@/lib/agents/agent-service";
import type { ModelOptions, ProviderDTO } from "@/lib/agents/provider-service";
import { createAgentAction, deleteAgentAction, listModelsAction, updateAgentAction } from "./actions";

type Msg = { ok: boolean; text: string } | null;

const textareaCls =
  "w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

export function AgentForm({
  agent,
  providers,
  initialModels,
}: {
  agent?: AgentDTO;
  providers: ProviderDTO[];
  /** Modelos da chave inicialmente selecionada (carregados no servidor). */
  initialModels: ModelOptions | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [providerId, setProviderId] = useState(agent?.providerId ?? providers[0]?.id ?? "");
  const [options, setOptions] = useState<ModelOptions | null>(initialModels);
  const [loadingModels, setLoadingModels] = useState(false);
  const [model, setModel] = useState(
    agent?.model ??
      initialModels?.models.find((m) => m.id === DEFAULT_MODEL[providers[0]?.provider ?? "anthropic"])?.id ??
      initialModels?.models[0]?.id ??
      "",
  );

  function onProviderChange(id: string) {
    setProviderId(id);
    setOptions(null);
    if (!id) return;
    setLoadingModels(true);
    listModelsAction(id).then((res) => {
      setLoadingModels(false);
      if (!res.ok) return setOptions({ models: [], fallback: true, error: res.error });
      setOptions(res.options);
      const kind = providers.find((p) => p.id === id)?.provider;
      const ids = res.options.models.map((m) => m.id);
      // Mantém o modelo se ele existir na nova lista; senão sugere o padrão do provedor.
      if (!ids.includes(model)) {
        setModel((kind && ids.includes(DEFAULT_MODEL[kind]) ? DEFAULT_MODEL[kind] : ids[0]) ?? "");
      }
    });
  }

  // O modelo já salvo no agente aparece mesmo que a API não o liste mais.
  const modelList = [...(options?.models ?? [])];
  if (model && !modelList.some((m) => m.id === model)) modelList.unshift({ id: model, label: `${model} (atual)` });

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
            <select
              id="model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              required
              disabled={!providerId || loadingModels}
              className="h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm disabled:bg-ink-50"
            >
              {!providerId && <option value="">Escolha uma chave primeiro</option>}
              {loadingModels && <option value="">Carregando modelos…</option>}
              {modelList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            {options?.fallback && (
              <p className="mt-1 text-xs text-warning">
                Não foi possível carregar a lista do provedor ({options.error}). Mostrando modelos comuns.
              </p>
            )}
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
