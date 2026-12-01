/**
 * Identidade visual dos agentes: paleta curada + avatar SVG gerado.
 * Funções puras, sem dependências (usadas no servidor e no navegador).
 *
 * O avatar é DETERMINÍSTICO: a mesma "semente" sempre produz o mesmo desenho,
 * então ele não muda sozinho; "sortear outro" só troca a semente salva no agente.
 */

// ---------------------------------------------------------------------------
// Paleta
// ---------------------------------------------------------------------------

export interface AgentColor {
  key: string;
  name: string;
  /** Cor principal: traços, selos e textos (contraste ≥ 4,5:1 sobre branco e sobre `tint`). */
  main: string;
  /** Tom claro de fundo. */
  tint: string;
}

// Curada para combinar com a marca (azul #263fa3 e coral #d97757) e para ter
// contraste de texto adequado. Sem vermelho puro: leria como "erro".
export const AGENT_COLORS: AgentColor[] = [
  { key: "azul", name: "Azul", main: "#263fa3", tint: "#e0e5f4" },
  { key: "coral", name: "Coral", main: "#a6532f", tint: "#fbe7de" },
  { key: "verde", name: "Verde", main: "#1b7a4b", tint: "#e0f3e8" },
  { key: "roxo", name: "Roxo", main: "#6b3fa0", tint: "#efe6f8" },
  { key: "turquesa", name: "Turquesa", main: "#0e6f6a", tint: "#dcf3f1" },
  { key: "rosa", name: "Rosa", main: "#a82d63", tint: "#fbe3ee" },
  { key: "ambar", name: "Âmbar", main: "#8a5a00", tint: "#fbf0d4" },
  { key: "ardosia", name: "Ardósia", main: "#3d4a6b", tint: "#e6e9f2" },
  { key: "indigo", name: "Índigo", main: "#4338ca", tint: "#e5e4fb" },
  { key: "ciano", name: "Ciano", main: "#0b6c8f", tint: "#dcf0f8" },
];

export const COLOR_KEYS = AGENT_COLORS.map((c) => c.key);

export function isColorKey(v: string): boolean {
  return COLOR_KEYS.includes(v);
}

// ---------------------------------------------------------------------------
// Semente e sorteio
// ---------------------------------------------------------------------------

const SEED_RE = /^[a-z0-9-]{1,40}$/;

export function isValidSeed(v: string): boolean {
  return SEED_RE.test(v);
}

/** Semente nova (12 caracteres hex). Usa o gerador criptográfico do ambiente. */
export function randomSeed(): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomColorKey(): string {
  const b = new Uint8Array(1);
  globalThis.crypto.getRandomValues(b);
  return COLOR_KEYS[b[0] % COLOR_KEYS.length];
}

function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Agentes antigos (sem semente/cor salvas) usam o id como semente e uma cor derivada dele. */
export function resolveAppearance(agent: {
  id: string;
  avatarSeed: string | null;
  color: string | null;
}): { seed: string; color: string } {
  const seed = agent.avatarSeed && isValidSeed(agent.avatarSeed) ? agent.avatarSeed : agent.id;
  const color = agent.color && isColorKey(agent.color) ? agent.color : COLOR_KEYS[fnv1a(seed + "#cor") % COLOR_KEYS.length];
  return { seed, color };
}

export function colorByKey(key: string): AgentColor {
  return AGENT_COLORS.find((c) => c.key === key) ?? AGENT_COLORS[0];
}

// ---------------------------------------------------------------------------
// Avatar
// ---------------------------------------------------------------------------

export interface AvatarShape {
  tag: "rect" | "circle" | "path";
  attrs: Record<string, string | number>;
}

/** Desenho do avatar em um quadro 64×64: lista de formas SVG (renderizadas como elementos React). */
export function avatarShapes(seed: string, colorKey: string): AvatarShape[] {
  const { main, tint } = colorByKey(colorKey);
  const rnd = mulberry32(fnv1a(seed));
  const pick = (n: number) => Math.floor(rnd() * n);
  const out: AvatarShape[] = [];
  const stroke = (color: string, w = 2.6) => ({
    fill: "none",
    stroke: color,
    strokeWidth: w,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  });

  const headKind = pick(4);
  const plate = pick(2) === 1;
  const eyeKind = pick(5);
  const mouthKind = pick(4);
  const antennaKind = pick(4);
  const accentKind = pick(4);
  // Círculo decorativo do fundo: centro e raio limitados para ficar sempre dentro do
  // quadrado arredondado (sem passar do canto).
  const blob = { x: 24 + pick(17), y: 24 + pick(17), r: 12 + pick(11) };

  // Fundo
  out.push({ tag: "rect", attrs: { x: 0, y: 0, width: 64, height: 64, rx: 18, fill: tint } });
  out.push({ tag: "circle", attrs: { cx: blob.x, cy: blob.y, r: blob.r, fill: main, opacity: 0.08 } });

  // Antena / parafusos (desenhados antes da cabeça, que cobre a base)
  if (antennaKind === 1) {
    out.push({ tag: "path", attrs: { d: "M32 20 L32 10", ...stroke(main, 2.6) } });
    out.push({ tag: "circle", attrs: { cx: 32, cy: 8.5, r: 3.2, fill: main } });
  } else if (antennaKind === 2) {
    out.push({ tag: "path", attrs: { d: "M24 21 L21 11", ...stroke(main, 2.4) } });
    out.push({ tag: "path", attrs: { d: "M40 21 L43 11", ...stroke(main, 2.4) } });
    out.push({ tag: "circle", attrs: { cx: 20.6, cy: 9.6, r: 2.4, fill: main } });
    out.push({ tag: "circle", attrs: { cx: 43.4, cy: 9.6, r: 2.4, fill: main } });
  } else if (antennaKind === 3) {
    out.push({ tag: "rect", attrs: { x: 6, y: 30, width: 7, height: 11, rx: 3.5, fill: main } });
    out.push({ tag: "rect", attrs: { x: 51, y: 30, width: 7, height: 11, rx: 3.5, fill: main } });
  }

  // Cabeça
  if (headKind === 0) out.push({ tag: "rect", attrs: { x: 12, y: 18, width: 40, height: 36, rx: 13, fill: main } });
  else if (headKind === 1) out.push({ tag: "circle", attrs: { cx: 32, cy: 36, r: 19.5, fill: main } });
  else if (headKind === 2) out.push({ tag: "rect", attrs: { x: 12, y: 21, width: 40, height: 31, rx: 6, fill: main } });
  else
    out.push({
      tag: "path",
      attrs: { d: "M32 17 L50 27 L50 44 L32 55 L14 44 L14 27 Z", fill: main, stroke: main, strokeWidth: 5, strokeLinejoin: "round" },
    });

  // Placa do rosto
  if (plate) out.push({ tag: "rect", attrs: { x: 18, y: 27, width: 28, height: 19, rx: 8, fill: tint, opacity: 0.95 } });
  const face = plate ? main : tint;

  // Olhos
  if (eyeKind === 0) {
    out.push({ tag: "circle", attrs: { cx: 25, cy: 34, r: 3.2, fill: face } });
    out.push({ tag: "circle", attrs: { cx: 39, cy: 34, r: 3.2, fill: face } });
  } else if (eyeKind === 1) {
    out.push({ tag: "rect", attrs: { x: 22.5, y: 29.5, width: 4.2, height: 9.5, rx: 2.1, fill: face } });
    out.push({ tag: "rect", attrs: { x: 37.3, y: 29.5, width: 4.2, height: 9.5, rx: 2.1, fill: face } });
  } else if (eyeKind === 2) {
    out.push({ tag: "rect", attrs: { x: 22, y: 31.5, width: 20, height: 5.5, rx: 2.75, fill: face } });
  } else if (eyeKind === 3) {
    out.push({ tag: "path", attrs: { d: "M21.5 36 Q25 30 28.5 36", ...stroke(face, 2.6) } });
    out.push({ tag: "path", attrs: { d: "M35.5 36 Q39 30 42.5 36", ...stroke(face, 2.6) } });
  } else {
    out.push({ tag: "circle", attrs: { cx: 32, cy: 34, r: 5.4, fill: face } });
    out.push({ tag: "circle", attrs: { cx: 32, cy: 34, r: 2.1, fill: plate ? tint : main } });
  }

  // Boca
  if (mouthKind === 1) out.push({ tag: "path", attrs: { d: "M27 44.5 L37 44.5", ...stroke(face, 2.4) } });
  else if (mouthKind === 2) out.push({ tag: "path", attrs: { d: "M26.5 43 Q32 49 37.5 43", ...stroke(face, 2.4) } });
  else if (mouthKind === 3) out.push({ tag: "path", attrs: { d: "M28 42.5 L28 46.5 M32 42.5 L32 46.5 M36 42.5 L36 46.5", ...stroke(face, 2) } });

  // Detalhes
  if (accentKind === 1 && !plate) {
    out.push({ tag: "rect", attrs: { x: 25, y: 23.5, width: 14, height: 2.6, rx: 1.3, fill: tint, opacity: 0.6 } });
  } else if (accentKind === 2) {
    out.push({ tag: "circle", attrs: { cx: 18.5, cy: 42, r: 2.4, fill: tint, opacity: 0.55 } });
    out.push({ tag: "circle", attrs: { cx: 45.5, cy: 42, r: 2.4, fill: tint, opacity: 0.55 } });
  } else if (accentKind === 3) {
    out.push({ tag: "circle", attrs: { cx: 18, cy: 25, r: 1.7, fill: tint, opacity: 0.7 } });
    out.push({ tag: "circle", attrs: { cx: 46, cy: 25, r: 1.7, fill: tint, opacity: 0.7 } });
  }

  return out;
}
