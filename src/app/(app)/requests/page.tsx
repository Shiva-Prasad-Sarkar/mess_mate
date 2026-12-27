import type { Metadata } from "next";
import { Decisions } from "@/components/Decisions";
import { NewRequestButtons, Withdraw } from "@/components/requests";
import { MenuVotes } from "@/components/votes";
import { enabledSlots, type SlotKey } from "@/lib/meals";
import { addDays, formatDay } from "@/lib/time";
import { isActive, isAdmin } from "@/server/ctx";
import { getHistory } from "@/server/services/meals";
import { listMenuRequests } from "@/server/services/menuVotes";
import { inCurrentMess } from "@/server/session";
import { memberNames, pendingItems, voteItem } from "@/server/views";

export const metadata: Metadata = { title: "Requests and complaints" };

const BADGE: Record<string, string> = {
  pending: "badge-amber",
  open: "badge-amber",
  approved: "badge-green",
  accepted: "badge-green",
  rejected: "badge-red",
  cancelled: "badge-gray",
  changed: "badge-green",
  withdrawn: "badge-gray",
  closed: "badge-gray",
  expired: "badge-gray",
};

export default async function RequestsPage() {
  const view = await inCurrentMess(async (ctx) => {
    const history = await getHistory(ctx);
    const menu = await listMenuRequests(ctx, addDays(ctx.now.date, -45));
    const names = await memberNames(ctx);
    const when = (date: string, slot: SlotKey) => `${ctx.mess.slots[slot].label}, ${formatDay(date)}`;
    const me = ctx.me.id;
    const admin = isAdmin(ctx);

    const items = [
      ...history.requests.map((r) => ({
        id: r.id,
        at: r.createdAt.getTime(),
        title: `${names.get(r.memberId)}: turn ${r.wantEat ? "ON" : "OFF"}`,
        detail: when(r.date, r.slot),
        note: r.reason,
        reply: r.decisionNote,
        status: r.status,
        withdraw: r.status === "pending" && r.memberId === me ? ("request" as const) : null,
      })),
      ...history.guests.map((g) => ({
        id: g.id,
        at: g.createdAt.getTime(),
        title: `${names.get(g.memberId)}: ${g.count} guest meal${g.count > 1 ? "s" : ""}`,
        detail: when(g.date, g.slot),
        note: g.note,
        reply: g.decisionNote,
        status: g.status,
        withdraw:
          (g.status === "pending" && g.memberId === me) || (g.status === "approved" && admin) ? ("guest" as const) : null,
      })),
      ...history.complaints.map((c) => ({
        id: c.id,
        at: c.createdAt.getTime(),
        title: `${names.get(c.memberId)}: did not get a meal`,
        detail: when(c.date, c.slot),
        note: c.message,
        reply: c.response,
        status: c.status,
        withdraw: null,
      })),
      // Requests still being voted on are shown above, with their buttons.
      ...menu
        .filter((r) => r.state !== "open")
        .map((r) => ({
          id: r.id,
          at: r.createdAt.getTime(),
          title: `${r.by} asked for ${r.food}`,
          detail: `${when(r.date, r.slot)} · ${r.yes} agreed, ${r.no} against`,
          note: r.note,
          reply: null,
          status: r.state === "passed" ? "changed" : r.state,
          withdraw: null,
        })),
    ].sort((a, b) => b.at - a.at);

    return {
      today: ctx.now.date,
      active: isActive(ctx),
      slots: enabledSlots(ctx.mess.slots).map((key) => ({ key, label: ctx.mess.slots[key].label })),
      pending: await pendingItems(ctx),
      votes: menu.filter((r) => r.state === "open").map((r) => voteItem(ctx, r)),
      items,
    };
  });

  return (
    <>
      <h1 className="text-lg font-extrabold">Requests and complaints</h1>
      {view.active && <NewRequestButtons today={view.today} slots={view.slots} />}
      <Decisions items={view.pending} />
      <MenuVotes items={view.votes} />
      <section className="card">
        <h2 className="card-title">Last 45 days</h2>
        <ul className="list">
          {view.items.map((item) => (
            <li key={item.id} className="py-3">
              <div className="row items-start">
                <div className="min-w-0">
                  <p className="font-semibold">{item.title}</p>
                  <p className="muted text-xs">{item.detail}</p>
                  {item.note && <p className="text-sm break-words">“{item.note}”</p>}
                  {item.reply && <p className="muted text-sm break-words">Reply: {item.reply}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className={`badge ${BADGE[item.status]}`}>{item.status}</span>
                  {item.withdraw && view.active && <Withdraw kind={item.withdraw} id={item.id} />}
                </div>
              </div>
            </li>
          ))}
        </ul>
        {view.items.length === 0 && <p className="muted mt-2">Nothing yet.</p>}
      </section>
    </>
  );
}
