import type { Metadata } from "next";
import Link from "next/link";
import { AddMember, MemberCard, type MemberCardData } from "@/components/members";
import { enabledSlots, ALL_WEEK } from "@/lib/meals";
import { isActive, isAdmin, listMembers } from "@/server/ctx";
import { inCurrentMess } from "@/server/session";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage() {
  const view = await inCurrentMess(async (ctx) => {
    const slots = enabledSlots(ctx.mess.slots);
    const members: MemberCardData[] = (await listMembers(ctx)).map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role,
      joined: !!m.userId,
      left: !!m.leftDate,
      joinedDate: m.joinedDate,
      leftDate: m.leftDate,
      pattern: m.pattern,
      usual:
        slots
          .filter((s) => m.pattern[s])
          .map((s) => ctx.mess.slots[s].label + (m.pattern[s] === ALL_WEEK ? "" : " (some days)"))
          .join(", ") || "No usual meals",
    }));
    members.sort((a, b) => Number(a.left) - Number(b.left));
    const dates = { today: ctx.now.date, startDate: ctx.mess.startDate, closedThrough: ctx.mess.closedThrough };
    return { members, dates, slots: ctx.mess.slots, meId: ctx.me.id, admin: isAdmin(ctx), active: isActive(ctx) };
  });

  return (
    <>
      <div className="row">
        <h1 className="text-lg font-extrabold">Members ({view.members.filter((m) => !m.left).length})</h1>
        <Link href="/invite" className="btn btn-soft btn-sm">
          Invite people
        </Link>
      </div>
      <section className="card">
        <ul className="list">
          {view.members.map((m) => (
            <MemberCard key={m.id} member={m} slots={view.slots} dates={view.dates} meId={view.meId} isAdmin={view.admin} active={view.active} />
          ))}
        </ul>
      </section>
      {view.admin && <AddMember slots={view.slots} dates={view.dates} />}
    </>
  );
}
