"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/agentes", label: "Meus agentes" },
  { href: "/agentes/chat", label: "Conversar" },
  { href: "/agentes/provedores", label: "Chaves de IA" },
];

export function AgentsTabs() {
  const pathname = usePathname();
  return (
    <div className="flex gap-1">
      {TABS.map((tab) => {
        const active =
          tab.href === "/agentes"
            ? pathname === "/agentes" || /^\/agentes\/(?!provedores|chat)/.test(pathname)
            : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              active ? "bg-brand-500 text-white" : "text-ink-600 hover:bg-ink-100"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
