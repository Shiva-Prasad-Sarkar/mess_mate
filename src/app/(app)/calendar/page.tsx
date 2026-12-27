import type { Metadata } from "next";
import Link from "next/link";
import { CalendarView, type CalendarDay } from "@/components/CalendarView";
import { LinkIcon } from "@/components/ui";
import { cutoffStamp, enabledSlots, formatUnits } from "@/lib/meals";
import { addDays, addMonths, formatMonth, isMonth, monthEnd, monthOf, monthStart } from "@/lib/time";
import { isActive, isAdmin, listMembers } from "@/server/ctx";
import { getDays } from "@/server/services/meals";
import { inCurrentMess } from "@/server/session";

export const metadata: Metadata = { title: "My meals" };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ m?: string; member?: string }> }) {
  const params = await searchParams;

  const view = await inCurrentMess(async (ctx) => {
    const today = ctx.now.date;
    const first = monthOf(ctx.mess.startDate);
    const last = addMonths(monthOf(today), 3);
    let month = params.m && isMonth(params.m) ? params.m : monthOf(today > ctx.mess.startDate ? today : ctx.mess.startDate);
    if (month < first) month = first;
    if (month > last) month = last;

    const members = await listMembers(ctx);
    const admin = isAdmin(ctx);
    const target = (admin && members.find((m) => m.id === params.member && !m.leftDate)) || ctx.me;
    const slots = enabledSlots(ctx.mess.slots);

    let plates = 0;
    let units = 0;
    const days: CalendarDay[] = (await getDays(ctx, monthStart(month), monthEnd(month))).map((day) => ({
      date: day.date,
      duty: day.dutyId === target.id,
      slots: day.slots.map((s) => {
        const entry = s.entries.find((e) => e.memberId === target.id);
        const eat = !!entry?.eat && !entry.waived;
        const guests = entry?.guests ?? 0;
        if (!s.cancelled) {
          const count = (eat ? 1 : 0) + guests;
          plates += count;
          units += count * s.units;
        }
        return { slot: s.slot, locked: s.locked, cancelled: s.cancelled, counted: !!entry, eat, guests };
      }),
    }));

    const todayStillOpen = slots.some((s) => ctx.now.stamp < cutoffStamp(today, ctx.mess.slots[s]));
    return {
      month,
      first,
      last,
      today,
      startDate: ctx.mess.startDate,
      firstOpen: today < ctx.mess.startDate ? ctx.mess.startDate : todayStillOpen ? today : addDays(today, 1),
      days,
      plates,
      units,
      memberId: target.id,
      meId: ctx.me.id,
      canEdit: isActive(ctx),
      members: admin ? members.filter((m) => !m.leftDate).map((m) => ({ id: m.id, name: m.name })) : [],
      slots: slots.map((key) => ({ key, label: ctx.mess.slots[key].label })),
    };
  });

  const link = (month: string) => `/calendar?m=${month}&member=${view.memberId}`;

  return (
    <>
      <div className="row">
        {view.month > view.first ? (
          <Link href={link(addMonths(view.month, -1))} aria-label="Previous month" className="btn btn-soft btn-icon">
            <LinkIcon name="left" />
          </Link>
        ) : (
          <span className="size-10 shrink-0" />
        )}
        <div className="text-center">
          <h1 className="text-lg font-extrabold">{formatMonth(view.month)}</h1>
          <p className="muted">
            {view.plates} plates · {formatUnits(view.units)} meals incl. planned
          </p>
        </div>
        {view.month < view.last ? (
          <Link href={link(addMonths(view.month, 1))} aria-label="Next month" className="btn btn-soft btn-icon">
            <LinkIcon name="right" />
          </Link>
        ) : (
          <span className="size-10 shrink-0" />
        )}
      </div>
      <CalendarView
        key={`${view.month}|${view.memberId}`}
        days={view.days}
        slots={view.slots}
        today={view.today}
        startDate={view.startDate}
        firstOpen={view.firstOpen}
        memberId={view.memberId}
        meId={view.meId}
        members={view.members}
        canEdit={view.canEdit}
      />
    </>
  );
}
