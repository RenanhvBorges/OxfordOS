import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/**
 * Markdown seguro para o texto que vem de modelos de IA.
 *  - Só um conjunto fixo de elementos de texto: sem imagens (carregar uma imagem
 *    externa vazaria dados na URL), sem HTML cru, sem iframes ou scripts.
 *  - Links só http/https/mailto (a limpeza padrão da biblioteca descarta `javascript:`),
 *    sempre em nova aba e sem enviar o referenciador.
 */
const ALLOWED = [
  "p", "br", "strong", "em", "del", "code", "pre", "blockquote", "hr",
  "ul", "ol", "li", "h1", "h2", "h3", "h4", "a",
  "table", "thead", "tbody", "tr", "th", "td",
];

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("md", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        allowedElements={ALLOWED}
        unwrapDisallowed
        skipHtml
        components={{
          a: ({ href, children: c }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow">
              {c}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
