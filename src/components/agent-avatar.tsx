import { avatarShapes, colorByKey } from "@/lib/agents/appearance";
import { cn } from "@/lib/utils";

/**
 * Avatar do agente: SVG gerado a partir da semente (sem imagens externas e sem
 * HTML injetado: as formas viram elementos React). `status` desenha um ponto de
 * estado no canto: verde = ativo, cinza = pausado.
 */
export function AgentAvatar({
  seed,
  color,
  size = 40,
  name,
  status,
  className,
}: {
  seed: string;
  color: string;
  size?: number;
  name?: string;
  status?: "ativo" | "pausado";
  className?: string;
}) {
  const shapes = avatarShapes(seed, color);
  const { main } = colorByKey(color);
  const dot = Math.max(8, Math.round(size * 0.26));
  return (
    <span className={cn("relative inline-flex shrink-0", className)} style={{ width: size, height: size }}>
      <svg
        viewBox="0 0 64 64"
        width={size}
        height={size}
        role="img"
        aria-label={name ? `Avatar de ${name}` : "Avatar do agente"}
        style={{ boxShadow: `0 0 0 1px ${main}22`, borderRadius: size * 0.28 }}
      >
        {shapes.map((s, i) => {
          const Tag = s.tag;
          return <Tag key={i} {...s.attrs} />;
        })}
      </svg>
      {status && (
        <span
          className="absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-white"
          style={{ width: dot, height: dot, background: status === "ativo" ? "#1f8f5a" : "#98a0bc" }}
          title={status === "ativo" ? "Ativo" : "Pausado"}
        />
      )}
    </span>
  );
}

/** Selo fixo "Agente": identifica mensagens e itens que vieram de um agente de IA, na cor dele. */
export function AgentTag({ color, className }: { color: string; className?: string }) {
  const { main, tint } = colorByKey(color);
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide", className)}
      style={{ background: tint, color: main }}
    >
      <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true">
        <rect x="2.5" y="5" width="11" height="8" rx="2.5" fill="currentColor" />
        <path d="M8 5V2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="8" cy="2" r="1.2" fill="currentColor" />
        <circle cx="6" cy="9" r="1" fill={tint} />
        <circle cx="10" cy="9" r="1" fill={tint} />
      </svg>
      Agente
    </span>
  );
}
