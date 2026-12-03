"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export interface NavItem {
  href: string;
  label: string;
  /** Contador (ex: não lidas). Some quando 0. */
  badge?: number;
}

export function SideNav({
  items,
  variant = "light",
}: {
  items: NavItem[];
  variant?: "light" | "on-blue";
}) {
  const pathname = usePathname();
  return (
    <nav className="space-y-1">
      {items.map((item) => {
        const active =
          item.href === "/"
            ? pathname === "/"
            : pathname.startsWith(item.href);

        const cls =
          variant === "on-blue"
            ? active
              ? "bg-white/15 text-white"
              : "text-white/70 hover:bg-white/10 hover:text-white"
            : active
              ? "bg-brand-50 text-brand-700"
              : "text-ink-600 hover:bg-ink-100";

        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "block rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              cls,
            )}
          >
            <span className="flex items-center justify-between gap-2">
              {item.label}
              {item.badge ? (
                <span className="rounded-full bg-accent-500 px-1.5 text-[11px] font-semibold leading-5 text-white">
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              ) : null}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
