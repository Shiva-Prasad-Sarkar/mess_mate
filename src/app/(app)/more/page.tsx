import type { Metadata } from "next";
import Link from "next/link";
import type { IconName } from "@/components/Icon";
import { Icon } from "@/components/Icon";
import { LinkIcon } from "@/components/ui";
import { inCurrentMess } from "@/server/session";
import { pendingItems } from "@/server/views";

export const metadata: Metadata = { title: "More" };

const LINKS: [string, IconName, string, string][] = [
  ["/requests", "chat", "Requests and complaints", "Late changes, guests, missed meals, menu requests"],
  ["/members", "users", "Members", "Usual meals, admins, add or remove"],
  ["/invite", "link", "Invite", "Code and QR for new members"],
  ["/notifications", "bell", "Notifications", "Turn on phone alerts"],
  ["/activity", "clock", "Activity", "Who changed what"],
  ["/settings", "settings", "Settings", "Final calculation date, meal times, cutoffs"],
  ["/account", "user", "My account", "Password, other messes, log out"],
];

export default async function MorePage() {
  const waiting = await inCurrentMess(async (ctx) => (await pendingItems(ctx)).length);
  return (
    <section className="card">
      <ul className="list">
        {LINKS.map(([href, icon, title, hint]) => (
          <li key={href}>
            <Link href={href} className="flex items-center gap-3 py-3">
              <Icon name={icon} className="size-6 text-emerald-700 dark:text-emerald-400" />
              <span className="flex-1">
                <span className="block font-bold">{title}</span>
                <span className="muted text-xs">{hint}</span>
              </span>
              {href === "/requests" && waiting > 0 && <span className="badge badge-red">{waiting} waiting</span>}
              <LinkIcon name="right" className="size-4 text-stone-400" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
