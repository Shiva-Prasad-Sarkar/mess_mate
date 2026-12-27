import type { Metadata } from "next";
import { formatStamp } from "@/lib/when";
import { getActivity } from "@/server/services/feed";
import { inCurrentMess } from "@/server/session";

export const metadata: Metadata = { title: "Activity" };

export default async function ActivityPage() {
  const view = await inCurrentMess(async (ctx) => ({ items: await getActivity(ctx), timezone: ctx.mess.timezone }));
  return (
    <>
      <h1 className="text-lg font-extrabold">Activity</h1>
      <p className="muted">Who changed what, so there is nothing to argue about.</p>
      <section className="card">
        <ul className="list">
          {view.items.map((a) => (
            <li key={a.id} className="py-2">
              <p className="text-sm break-words">{a.summary}</p>
              <p className="muted text-xs">{formatStamp(a.createdAt, view.timezone)}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
