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
