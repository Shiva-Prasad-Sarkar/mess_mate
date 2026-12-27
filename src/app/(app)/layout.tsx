import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/Icon";
import { Nav } from "@/components/Nav";
import { unreadCount } from "@/server/services/feed";
import { getCurrentMessId, getMemberships, requireUser } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const messId = await getCurrentMessId(user.id);
  if (!messId) redirect("/start");
  const mess = (await getMemberships(user.id)).find((m) => m.messId === messId)!;
  const unread = await unreadCount(user.id);

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-stone-100/90 backdrop-blur dark:border-stone-800 dark:bg-stone-950/90">
        <div className="row mx-auto max-w-2xl px-4 py-3">
          <Link href="/home" className="truncate text-lg font-extrabold tracking-tight">
            {mess.name}
          </Link>
          <Link
            href="/notifications"
            aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
            className="relative rounded-full p-1.5"
          >
            <Icon name="bell" />
            {unread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[11px] leading-5 font-bold text-white">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-4 px-4 pt-4 pb-28">{children}</main>
      <Nav />
    </>
  );
}
