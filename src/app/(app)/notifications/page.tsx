import type { Metadata } from "next";
import { NotificationList, PushToggle } from "@/components/account";
import { formatStamp } from "@/lib/when";
import { listNotifications } from "@/server/services/feed";
import { inCurrentMess, requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await requireUser();
  const timezone = await inCurrentMess(async (ctx) => ctx.mess.timezone);
  const items = (await listNotifications(user.id)).map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    url: n.url,
    when: formatStamp(n.createdAt, timezone),
    unread: !n.readAt,
  }));
  return (
    <>
      <h1 className="text-lg font-extrabold">Notifications</h1>
      <PushToggle />
      <section className="card">
        <NotificationList items={items} />
        {items.length === 0 && <p className="muted">Nothing yet.</p>}
      </section>
    </>
  );
}
