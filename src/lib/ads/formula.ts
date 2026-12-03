/**
 * Fórmulas das métricas personalizadas (sem I/O e sem eval).
 *
 * Sintaxe: números, + - * / e parênteses, e variáveis entre chaves com a
 * chave de um KPI — ex: "{ev:std.landing_page_view} / {clicks}". Qualquer
 * divisão por zero (ou variável sem dado) torna o resultado indefinido.
 */

export type Expr =
  | { t: "num"; v: number }
  | { t: "var"; key: string }
  | { t: "neg"; e: Expr }
  | { t: "bin"; op: "+" | "-" | "*" | "/"; l: Expr; r: Expr };

export const MAX_FORMULA_LENGTH = 400;

type Token = { k: "num"; v: number } | { k: "var"; key: string } | { k: "op"; v: string };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
    } else if (/[0-9.,]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.,]/.test(src[j])) j++;
      // Aceita vírgula decimal (padrão brasileiro).
      const v = Number(src.slice(i, j).replace(",", "."));
      if (!Number.isFinite(v)) throw new Error(`Número inválido: ${src.slice(i, j)}`);
      out.push({ k: "num", v });
      i = j;
    } else if (c === "{") {
      const j = src.indexOf("}", i);
      if (j < 0) throw new Error("Falta fechar uma chave }.");
      const key = src.slice(i + 1, j).trim();
      if (!key) throw new Error("Variável vazia {}.");
      out.push({ k: "var", key });
      i = j + 1;
    } else if ("+-*/()".includes(c)) {
      out.push({ k: "op", v: c });
      i++;
    } else {
      throw new Error(`Caractere não permitido: "${c}". Use variáveis entre chaves, números e + - * / ( ).`);
    }
  }
  return out;
}

/** Converte a fórmula em árvore. Lança Error com mensagem em português. */
export function parseFormula(src: string): Expr {
  if (src.length > MAX_FORMULA_LENGTH) throw new Error("Fórmula muito longa.");
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => peek()?.k === "op" && (peek() as { v: string }).v === v;

  function expr(): Expr {
    let l = term();
    while (isOp("+") || isOp("-")) {
      const op = (tokens[pos++] as { v: "+" | "-" }).v;
      l = { t: "bin", op, l, r: term() };
    }
    return l;
  }
  function term(): Expr {
    let l = factor();
    while (isOp("*") || isOp("/")) {
      const op = (tokens[pos++] as { v: "*" | "/" }).v;
      l = { t: "bin", op, l, r: factor() };
    }
    return l;
  }
  function factor(): Expr {
    const tk = peek();
    if (!tk) throw new Error("A fórmula termina no meio de uma conta.");
    if (isOp("-")) {
      pos++;
      return { t: "neg", e: factor() };
    }
    if (isOp("(")) {
      pos++;
      const e = expr();
      if (!isOp(")")) throw new Error("Falta fechar um parêntese.");
      pos++;
      return e;
    }
    pos++;
    if (tk.k === "num") return { t: "num", v: tk.v };
    if (tk.k === "var") return { t: "var", key: tk.key };
    throw new Error(`Operador fora do lugar: "${tk.v}".`);
  }

  if (tokens.length === 0) throw new Error("A fórmula está vazia.");
  const e = expr();
  if (pos < tokens.length) throw new Error("Há algo sobrando no fim da fórmula.");
  return e;
}

export function formulaVariables(e: Expr, out = new Set<string>()): Set<string> {
  if (e.t === "var") out.add(e.key);
  else if (e.t === "neg") formulaVariables(e.e, out);
  else if (e.t === "bin") {
    formulaVariables(e.l, out);
    formulaVariables(e.r, out);
  }
  return out;
}

/** Avalia a árvore. `resolve` devolve null quando a variável não tem dado. */
export function evaluate(e: Expr, resolve: (key: string) => number | null): number | null {
  switch (e.t) {
    case "num":
      return e.v;
    case "var":
      return resolve(e.key);
    case "neg": {
      const v = evaluate(e.e, resolve);
      return v === null ? null : -v;
    }
    case "bin": {
      const l = evaluate(e.l, resolve);
      const r = evaluate(e.r, resolve);
      if (l === null || r === null) return null;
      if (e.op === "+") return l + r;
      if (e.op === "-") return l - r;
      if (e.op === "*") return l * r;
      if (r === 0) return null;
      const v = l / r;
      return Number.isFinite(v) ? v : null;
    }
  }
}
