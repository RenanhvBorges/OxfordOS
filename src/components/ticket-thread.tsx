import { TZ } from "@/lib/dates";

const fmt = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TZ,
});

export interface ThreadMessage {
  id: string;
  authorType: string;
  authorName: string;
  body: string;
  createdAt: Date;
}

/** Conversa do chamado. `viewer` define de que lado aparecem as mensagens "minhas". */
export function TicketThread({
  messages,
  viewer,
}: {
  messages: ThreadMessage[];
  viewer: "cliente" | "equipe";
}) {
  return (
    <ul className="space-y-3">
      {messages.map((m) => {
        const mine = m.authorType === viewer;
        return (
          <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] rounded-xl px-4 py-3 text-sm ${
                mine ? "bg-brand-50 text-ink-900" : "bg-white text-ink-900 ring-1 ring-ink-100"
              }`}
            >
              <p className="mb-1 text-xs text-ink-500">
                <span className="font-medium text-ink-700">
                  {m.authorName}
                  {m.authorType === "equipe" ? " · Oxford" : ""}
                </span>{" "}
                · {fmt.format(m.createdAt)}
              </p>
              <p className="whitespace-pre-wrap break-words">{m.body}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
