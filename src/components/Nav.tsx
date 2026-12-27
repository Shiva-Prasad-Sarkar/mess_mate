"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LinkIcon, LinkText } from "./ui";

const TABS = [
  { href: "/home", label: "Today", icon: "home" },
  { href: "/calendar", label: "My meals", icon: "calendar" },
  { href: "/money", label: "Money", icon: "wallet" },
  { href: "/menu", label: "Menu", icon: "utensils" },
  { href: "/more", label: "More", icon: "more" },
] as const;

const UNDER_MORE = ["/requests", "/members", "/invite", "/settings", "/activity", "/account", "/notifications"];

export function Nav() {
  const path = usePathname();
  const isActive = (href: string) =>
    path.startsWith(href) || (href === "/more" && UNDER_MORE.some((p) => path.startsWith(p)));
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-stone-800 dark:bg-stone-900/95"
    >
      <ul className="mx-auto flex max-w-2xl">
        {TABS.map((tab) => (
          <li key={tab.href} className="flex-1">
            <Link
              href={tab.href}
              aria-current={isActive(tab.href) ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold transition-colors ${
                isActive(tab.href) ? "text-emerald-700 dark:text-emerald-400" : "text-stone-500 dark:text-stone-400"
              }`}
            >
              <LinkIcon name={tab.icon} className="size-6" />
              <LinkText>{tab.label}</LinkText>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
