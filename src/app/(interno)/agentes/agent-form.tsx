"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label } from "@/components/ui";
import { AgentAvatar } from "@/components/agent-avatar";
import { AGENT_COLORS, colorByKey, randomColorKey, randomSeed } from "@/lib/agents/appearance";
import { GROUP_LABEL, TOOL_CATALOG } from "@/lib/agents/tools/catalog";
import { ACTION_CATALOG, DEFAULT_ACTION_LIMITS } from "@/lib/agents/actions/catalog";
import { AGENT_TEMPLATES } from "@/lib/agents/templates";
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
  initialAppearance,
  clients,
}: {
  agent?: AgentDTO;
  /** Clientes que o dono enxerga (para vincular ao agente). */
  clients: { id: string; name: string }[];
  providers: ProviderDTO[];
  /** Modelos da chave inicialmente selecionada (carregados no servidor). */
  initialModels: ModelOptions | null;
  /** Aparência sorteada no servidor para um agente novo (evita divergência na hidratação). */
  initialAppearance?: { seed: string; color: string };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [name, setName] = useState(agent?.name ?? "");
  const [instructions, setInstructions] = useState(agent?.instructions ?? "");
  const [personality, setPersonality] = useState(agent?.personality ?? "");
  const [isActive, setIsActive] = useState(agent?.isActive ?? true);
  const [teamChat, setTeamChat] = useState(agent?.teamChat ?? true);
  const [tools, setTools] = useState<string[]>(agent?.tools ?? []);
  const [clientIds, setClientIds] = useState<string[]>(agent?.clientIds ?? []);
  const [allowedActions, setAllowedActions] = useState<string[]>(agent?.allowedActions ?? []);
  const [simulate, setSimulate] = useState(agent?.limits.actions.simulate ?? true);
  const [seed, setSeed] = useState(agent?.seed ?? initialAppearance?.seed ?? "novo");
  const [color, setColor] = useState(agent?.color ?? initialAppearance?.color ?? "azul");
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
      name,
      instructions,
      personality,
      providerId,
      model,
      maxRunsPerDay: String(data.get("maxRunsPerDay") ?? ""),
      maxTeamRunsPerDay: String(data.get("maxTeamRunsPerDay") ?? ""),
      isActive,
      teamChat,
      avatarSeed: seed,
      color,
      tools,
      clientIds,
      allowedActions,
      simulate,
      maxActionsPerRun: String(data.get("maxActionsPerRun") ?? ""),
      maxActionsPerDay: String(data.get("maxActionsPerDay") ?? ""),
      maxBudgetChangePct: String(data.get("maxBudgetChangePct") ?? ""),
    };
    if (!simulate && allowedActions.length && !(agent && !agent.limits.actions.simulate)) {
      if (!confirm("Simulação DESLIGADA: este agente vai alterar campanhas de verdade nas plataformas (dentro dos limites). Confirmar?")) return;
    }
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

  function applyTemplate(key: string) {
    const t = AGENT_TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    if ((name || instructions) && !confirm("Substituir o nome, as instruções e a personalidade atuais pelo modelo?")) return;
    setName(t.name);
    setInstructions(t.instructions);
    setPersonality(t.personality);
  }

  const toggle = (list: string[], set: (v: string[]) => void, key: string) =>
    set(list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);
  // Vínculos que o dono já não enxerga continuam listados (para poder removê-los).
  const clientOptions = [
    ...clients,
    ...clientIds.filter((id) => !clients.some((c) => c.id === id)).map((id) => ({ id, name: "Cliente sem acesso" })),
  ];

  function reroll() {
    setSeed(randomSeed());
    setColor(randomColorKey());
  }

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4">
        {!agent && (
          <div className="rounded-lg bg-ink-50 p-3">
            <p className="text-sm font-medium text-ink-800">Começar de um modelo</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {AGENT_TEMPLATES.map((t) => (
                <Button key={t.key} type="button" size="sm" variant="secondary" onClick={() => applyTemplate(t.key)}>
                  {t.label}
                </Button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-4 rounded-lg border border-ink-100 p-3">
          <AgentAvatar seed={seed} color={color} size={72} name={name || "agente"} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink-800">Aparência</p>
            <div className="mt-2 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Cor do agente">
              {AGENT_COLORS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={color === c.key}
                  aria-label={c.name}
                  title={c.name}
                  onClick={() => setColor(c.key)}
                  className="h-7 w-7 rounded-full border-2 transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                  style={{
                    background: c.main,
                    borderColor: color === c.key ? "#0a0d1a" : "transparent",
                    boxShadow: color === c.key ? "0 0 0 2px #fff inset" : undefined,
                  }}
                />
              ))}
              <Button type="button" size="sm" variant="secondary" onClick={reroll}>
                Sortear aparência
              </Button>
            </div>
            <p className="mt-1 text-xs text-ink-500">
              Cor: {colorByKey(color).name}. O desenho é gerado a partir de uma semente e não muda sozinho.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Label htmlFor="name">Nome</Label>
            <Input id="name" name="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Analista de campanhas" />
          </div>
          <div className="flex items-end gap-2 pb-2">
            <input id="isActive" name="isActive" type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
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
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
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
            value={personality}
            onChange={(e) => setPersonality(e.target.value)}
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
            <p className="mt-1 text-xs text-ink-500">Suas execuções: teste, chat privado e agendamentos.</p>
          </div>
        </div>
        <div className="max-w-xs">
          <Label htmlFor="maxTeamRunsPerDay">Chamadas da equipe/dia</Label>
          <Input
            id="maxTeamRunsPerDay"
            name="maxTeamRunsPerDay"
            type="number"
            min={1}
            max={10000}
            defaultValue={agent?.limits.maxTeamRunsPerDay ?? ""}
            placeholder="30 (padrão)"
          />
          <p className="mt-1 text-xs text-ink-500">
            Cota à parte para colegas que chamam este agente nos chats da equipe: não consome a sua.
          </p>
        </div>
        <label className="flex items-start gap-2 text-sm text-ink-700">
          <input type="checkbox" className="mt-0.5" checked={teamChat} onChange={(e) => setTeamChat(e.target.checked)} />
          <span>
            Disponível nos chats da equipe
            <span className="block text-xs text-ink-500">
              Qualquer colaborador do chat de um cliente em que você participa pode chamar este agente com @.
              Quem não é você só recebe análise e resposta, e o uso conta na sua chave de IA (cota própria abaixo).
              Atenção: as instruções do agente podem ser reveladas a quem o chamar.
            </span>
          </span>
        </label>

        <fieldset className="rounded-lg border border-ink-100 p-3">
          <legend className="px-1 text-sm font-medium text-ink-800">Ferramentas</legend>
          <div className="grid gap-2 md:grid-cols-2">
            {TOOL_CATALOG.map((t) => (
              <label key={t.key} className={`flex items-start gap-2 text-sm ${t.comingSoon ? "text-ink-400" : "text-ink-700"}`}>
                <input
                  type="checkbox"
                  className="mt-0.5"
                  disabled={t.comingSoon}
                  checked={tools.includes(t.key)}
                  onChange={() => toggle(tools, setTools, t.key)}
                />
                <span>
                  {t.label}
                  {t.comingSoon && <span className="ml-1 text-xs">(em breve)</span>}
                  <span className="block text-xs text-ink-500">
                    {GROUP_LABEL[t.group]} · {t.description}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-500">
            Ferramentas que gravam só funcionam quando você mesmo chama o agente (ou nos agendamentos). Colegas que o
            chamam no chat da equipe só dão acesso de leitura, e só ao cliente daquele chat.
          </p>
        </fieldset>

        {tools.includes("acoes_plataformas") && (
          <fieldset className="rounded-lg border border-warning/40 p-3">
            <legend className="px-1 text-sm font-medium text-ink-800">Ações nas plataformas (Meta e Google Ads)</legend>
            <div className="grid gap-2">
              {ACTION_CATALOG.map((a) => (
                <label key={a.key} className="flex items-start gap-2 text-sm text-ink-700">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={allowedActions.includes(a.key)}
                    onChange={() => toggle(allowedActions, setAllowedActions, a.key)}
                  />
                  <span>
                    {a.label}
                    <span className="block text-xs text-ink-500">{a.description}</span>
                  </span>
                </label>
              ))}
            </div>
            <label className="mt-3 flex items-start gap-2 text-sm text-ink-700">
              <input type="checkbox" className="mt-0.5" checked={simulate} onChange={(e) => setSimulate(e.target.checked)} />
              <span>
                Modo simulação (recomendado até validar)
                <span className="block text-xs text-ink-500">
                  O agente &quot;age&quot; e o log registra, mas nada é enviado à plataforma.
                </span>
              </span>
            </label>
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <div>
                <Label htmlFor="maxActionsPerRun">Ações por execução</Label>
                <Input id="maxActionsPerRun" name="maxActionsPerRun" type="number" min={1} max={50} defaultValue={agent?.limits.actions.maxActionsPerRun ?? ""} placeholder={`${DEFAULT_ACTION_LIMITS.maxActionsPerRun} (padrão)`} />
              </div>
              <div>
                <Label htmlFor="maxActionsPerDay">Ações por dia</Label>
                <Input id="maxActionsPerDay" name="maxActionsPerDay" type="number" min={1} max={500} defaultValue={agent?.limits.actions.maxActionsPerDay ?? ""} placeholder={`${DEFAULT_ACTION_LIMITS.maxActionsPerDay} (padrão)`} />
              </div>
              <div>
                <Label htmlFor="maxBudgetChangePct">Variação máx. do orçamento (%)</Label>
                <Input id="maxBudgetChangePct" name="maxBudgetChangePct" type="number" min={1} max={100} defaultValue={agent?.limits.actions.maxBudgetChangePct ?? ""} placeholder={`${DEFAULT_ACTION_LIMITS.maxBudgetChangePct} (padrão)`} />
              </div>
            </div>
            <p className="mt-2 text-xs text-ink-500">
              Ações só rodam no seu chat privado ou em agendamentos com &quot;permitir ações&quot; ligado, e só se o
              interruptor geral (AGENTS_ACTIONS_ENABLED) estiver ativo no servidor. Um objeto só tem o orçamento
              alterado uma vez a cada 24h.
            </p>
          </fieldset>
        )}

        <fieldset className="rounded-lg border border-ink-100 p-3">
          <legend className="px-1 text-sm font-medium text-ink-800">Clientes em que o agente atua</legend>
          {clientOptions.length === 0 ? (
            <p className="text-sm text-ink-500">Você não tem clientes visíveis.</p>
          ) : (
            <div className="grid max-h-48 gap-1 overflow-y-auto md:grid-cols-2">
              {clientOptions.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm text-ink-700">
                  <input type="checkbox" checked={clientIds.includes(c.id)} onChange={() => toggle(clientIds, setClientIds, c.id)} />
                  {c.name}
                </label>
              ))}
            </div>
          )}
          <p className="mt-2 text-xs text-ink-500">
            Os documentos e as diretrizes só são acessíveis nos clientes marcados aqui. Sem vínculo, as ferramentas de
            documentos não têm onde atuar.
          </p>
        </fieldset>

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
