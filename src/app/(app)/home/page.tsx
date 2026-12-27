import type { Metadata } from "next";
import Link from "next/link";
import { Decisions } from "@/components/Decisions";
import { DutySwap, MyMeals, QuickActions, WhoEats, type EatingSlot, type MyMeal } from "@/components/home";
import { Icon } from "@/components/Icon";
import { DateJump, LinkIcon } from "@/components/ui";
import { MenuVotes } from "@/components/votes";
import { enabledSlots, formatUnits } from "@/lib/meals";
import { formatMoney } from "@/lib/money";
import { addDays, dateRange, daysBetween, formatDay, formatRange, formatTime, isDate, relativeDay } from "@/lib/time";
import { isActive, isAdmin, listMembers } from "@/server/ctx";
import { loadMenuData } from "@/server/finalize";
import { canApprove, canChangeMenu, loadDuty } from "@/server/services/duty";
import { getAnnouncements, getDays, getMyDay } from "@/server/services/meals";
import { majority, listMenuRequests, votersOn } from "@/server/services/menuVotes";
import { getReport } from "@/server/services/money";
import { inCurrentMess } from "@/server/session";
import { pendingItems, voteItem } from "@/server/views";

export const metadata: Metadata = { title: "Today" };

function minutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export default async function HomePage({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const { d } = await searchParams;

  const view = await inCurrentMess(async (ctx) => {
    const today = ctx.now.date;
    const first = ctx.mess.startDate;
    // Before the first meal day there is nothing to show, so the first day is shown instead.
    const home = today < first ? first : today;
    const last = addDays(home, 60);
    const date = d && isDate(d) && d >= first && d <= last ? d : home;
    const [day] = await getDays(ctx, date, date);
    const members = await listMembers(ctx);
    const { foodMap } = await loadMenuData(ctx.db, ctx.mess.id);
    const own = await getMyDay(ctx, date);
    const me = ctx.me;
    const admin = isAdmin(ctx);
    const active = isActive(ctx);

    const myMeals: MyMeal[] = day.slots.map((s) => {
      const entry = s.entries.find((e) => e.memberId === me.id);
      const [closeDate, closeTime] = s.cutoff.split(" ");
      const when = relativeDay(closeDate, today).replace(/^(Today|Tomorrow|Yesterday)$/, (word) => word.toLowerCase());
      let closes = `${s.locked ? "Closed" : "Open until"} ${when} ${formatTime(closeTime)}`;
      if (!s.locked && closeDate === today) {
        const left = minutes(closeTime) - minutes(ctx.now.time);
        if (left < 360) closes += ` · ${left >= 60 ? `${Math.floor(left / 60)}h ` : ""}${left % 60}m left`;
      }
      const openRequest = own.requests.find((r) => r.slot === s.slot);
      const openComplaint = own.complaints.some((c) => c.slot === s.slot);
      const eating = !!entry?.eat && !entry.waived;
      return {
        slot: s.slot,
        label: s.label,
        food: s.foodName,
        units: formatUnits(s.units),
        closes,
        locked: s.locked,
        cancelled: s.cancelled,
        note: s.note,
        counted: !!entry,
        eat: !!entry?.eat,
        waived: !!entry?.waived,
        guests: own.guests
          .filter((g) => g.slot === s.slot)
          .map((g) => ({
            id: g.id,
            count: g.count,
            status: g.status as "approved" | "pending",
            canCancel: active && (admin || g.status === "pending" || !s.locked),
          })),
        pendingWant: openRequest ? openRequest.wantEat : null,
        canRequest: active && s.locked && !s.cancelled && date >= today && !openRequest,
        canComplain:
          active && s.locked && !s.cancelled && eating && !openComplaint && date <= today && date >= addDays(today, -7),
        openComplaint,
      };
    });

    const eatingSlots: EatingSlot[] = day.slots.map((s) => ({
      slot: s.slot,
      label: s.label,
      food: s.foodName,
      foodId: s.foodId,
      units: formatUnits(s.units),
      cancelled: s.cancelled,
      locked: s.locked,
      plates: s.eating + s.guestCount,
      people: s.entries.map((e) => ({
        id: e.memberId,
        name: members.find((m) => m.id === e.memberId)?.name ?? "?",
        eat: e.eat,
        waived: e.waived,
        guests: e.guests,
      })),
    }));

    const report = await getReport(ctx);
    const duty = await loadDuty(ctx);
    const requests = await listMenuRequests(ctx);
    const dutyName = members.find((m) => m.id === day.dutyId)?.name ?? null;

    // Who can change this day's menu, and what everyone else needs for it to change.
    const upcoming = active && date >= today;
    const mayChange = upcoming && (await canChangeMenu(ctx, date));
    const voters = votersOn(members, date);
    const ask =
      upcoming && !mayChange && voters.some((m) => m.id === me.id)
        ? { needed: majority(voters.length), voters: voters.length, market: dutyName }
        : null;
    const rule = mayChange
      ? day.dutyId === me.id
        ? "You have market this day, so only you can change the menu."
        : "Nobody has market this day, so you can change the menu as admin."
      : ask
        ? dutyName
          ? `Only ${dutyName}, who has market this day, can change the menu. You can ask for a change.`
          : "Nobody has market this day. You can ask for a menu change."
        : null;

    return {
      today,
      date,
      home,
      first,
      last,
      currency: ctx.mess.currency,
      meId: me.id,
      admin,
      active,
      canApprove: await canApprove(ctx, date),
      dutyId: day.dutyId,
      dutyName,
      myNextDuty: dateRange(addDays(today, 1), addDays(today, 60)).find((x) => duty.on(x) === me.id) ?? null,
      mayChange,
      ask,
      rule,
      requested: requests.filter((r) => r.date === date).map((r) => r.slot),
      votes: requests.map((r) => voteItem(ctx, r)),
      members: members.map((m) => ({ id: m.id, name: m.name, left: !!m.leftDate, joined: m.joinedDate, leftOn: m.leftDate })),
      slots: enabledSlots(ctx.mess.slots).map((key) => ({ key, label: ctx.mess.slots[key].label })),
      foods: [...foodMap.values()]
        .filter((f) => !f.archived)
        .map((f) => ({ id: f.id, name: f.name, units: formatUnits(f.units) })),
      myMeals,
      eatingSlots,
      announcements: await getAnnouncements(ctx, date),
      pending: await pendingItems(ctx),
      mine: report.rows.find((r) => r.memberId === me.id),
      marketTotal: report.mealTotal,
      myMarket: report.expenses
        .filter((e) => e.payerId === me.id && e.category === "meal")
        .reduce((sum, e) => sum + e.amount, 0),
      rate: report.rate,
      period: report.period,
    };
  });

  const { date, today, currency, period } = view;
  const isMyDuty = view.dutyId === view.meId;
  const canAssign = view.active && view.admin && date >= today;
  const dayName = relativeDay(date, today);
  const onDay = /^(Today|Tomorrow|Yesterday)$/.test(dayName) ? dayName.toLowerCase() : `on ${dayName}`;
  const past = date < today;
  const who = view.dutyName ?? "Nobody";
  const marketTitle = isMyDuty
    ? date === today
      ? "Today is your market day"
      : `You ${past ? "had" : "have"} market ${onDay}`
    : date === today
      ? "Not your market day today"
      : `${who} ${past ? "had" : "has"} market ${onDay}`;
  const nextIn = view.myNextDuty ? daysBetween(today, view.myNextDuty) : 0;
  const balance = view.mine?.closing ?? 0;
  const daysLeft = daysBetween(today, period.end);
  const arrow = (to: string, icon: "left" | "right", label: string, enabled: boolean) =>
    enabled ? (
      <Link href={`/home?d=${to}`} aria-label={label} className="btn btn-soft btn-icon">
        <LinkIcon name={icon} />
      </Link>
    ) : (
      <span className="btn btn-soft btn-icon opacity-30">
        <Icon name={icon} className="size-5" />
      </span>
    );

  return (
    <>
      <div className="row">
        {arrow(addDays(date, -1), "left", "Previous day", date > view.first)}
        <DateJump value={date} min={view.first} max={view.last} href="/home?d=" label="Go to a date">
          <h1 className="text-lg font-extrabold">{relativeDay(date, today)}</h1>
          <p className="muted flex items-center justify-center gap-1">
            {formatDay(date)}
            <Icon name="down" className="size-3.5" />
          </p>
        </DateJump>
        {arrow(addDays(date, 1), "right", "Next day", date < view.last)}
      </div>
      {date !== view.home && (
        <Link href="/home" className="btn btn-soft btn-sm w-full">
          Back to today
        </Link>
      )}
      {today < view.first && <p className="notice">Meals are counted from {formatDay(view.first)}.</p>}

      {view.announcements.map((a) => (
        <div key={a.id} className="notice flex gap-3">
          <Icon name={a.type === "maid" ? "absent" : a.type === "menu" ? "utensils" : "megaphone"} className="mt-0.5 size-5 text-amber-700 dark:text-amber-400" />
          <div className="min-w-0">
            <p className="font-bold">{a.title}</p>
            {a.body && <p className="break-words">{a.body}</p>}
          </div>
        </div>
      ))}

      <Decisions items={view.pending} />
      <MenuVotes items={view.votes} />

      <section className={`card ${isMyDuty ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950" : ""}`}>
        <div className="flex items-start gap-3">
          <Icon name="cart" className="mt-0.5 size-6 text-emerald-700 dark:text-emerald-400" />
          <div className="min-w-0">
            <h2 className="card-title">{marketTitle}</h2>
            {!isMyDuty && date === today && <p>{who} has market today.</p>}
            {date === today && (
              <p className="muted">
                {view.myNextDuty
                  ? `Your next market day: ${formatDay(view.myNextDuty)} (${nextIn === 1 ? "tomorrow" : `in ${nextIn} days`})`
                  : isMyDuty
                    ? "You have no other market day on the schedule."
                    : "You have no market day on the schedule."}
              </p>
            )}
          </div>
        </div>
        {isMyDuty && view.eatingSlots.length > 0 && (
          <div className="mt-3 flex gap-2 text-center">
            {view.eatingSlots.map((s) => (
              <div key={s.slot} className="flex-1 rounded-xl bg-white p-2 dark:bg-stone-900">
                <p className="text-2xl font-extrabold">{s.cancelled ? 0 : s.plates}</p>
                <p className="muted text-xs">{s.label} plates</p>
              </div>
            ))}
          </div>
        )}
        {canAssign && (
          <div className="row mt-3 border-t border-stone-200 pt-3 dark:border-stone-800">
            <span className="muted text-xs">Change who shops (admin)</span>
            <DutySwap date={date} dutyId={view.dutyId} members={view.members} />
          </div>
        )}
      </section>

      <Link href="/money" className="card block">
        <div className="row">
          <h2 className="card-title">Till now</h2>
          <Icon name="right" className="size-4 text-stone-400" />
        </div>
        <p className="muted text-xs">
          {formatRange(period.start, period.end)}
          {daysLeft >= 0 && today >= period.start && ` · final calculation ${daysLeft === 0 ? "today" : `in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`}`}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div>
            <p className="text-xl font-extrabold">{formatUnits(view.mine?.units ?? 0)}</p>
            <p className="muted text-xs">Your total meals</p>
          </div>
          <div>
            <p className="text-xl font-extrabold">{formatMoney(view.marketTotal, currency)}</p>
            <p className="muted text-xs">Total market money</p>
          </div>
          <div>
            <p className="text-xl font-extrabold">{formatMoney(view.myMarket, currency)}</p>
            <p className="muted text-xs">Market money you paid</p>
          </div>
        </div>
        <div className="row mt-3 border-t border-stone-200 pt-2 text-sm dark:border-stone-800">
          <span className="muted">{formatMoney(view.rate, currency)} per meal</span>
          <span className={`font-bold ${balance < 0 ? "text-rose-600" : "text-emerald-700 dark:text-emerald-400"}`}>
            {balance < 0 ? `You owe ${formatMoney(-balance, currency)}` : balance > 0 ? `You get ${formatMoney(balance, currency)}` : "Nothing to pay"}
          </span>
        </div>
      </Link>

      <MyMeals date={date} today={today} slots={view.slots} meals={view.myMeals} />

      {view.active && (
        <QuickActions
          date={date}
          today={today}
          slots={view.slots}
          members={view.members}
          meId={view.meId}
          isAdmin={view.admin}
          currency={currency}
          startDate={view.first}
          canCancel={view.canApprove}
        />
      )}
      <Link href="/calendar" className="btn btn-soft w-full">
        <Icon name="calendar" className="size-5" />
        Turn meals off or on for many days
      </Link>

      {view.eatingSlots.length > 0 && (
        <WhoEats
          date={date}
          slots={view.eatingSlots}
          foods={view.foods}
          canCancel={view.canApprove}
          isAdmin={view.admin}
          mayChange={view.mayChange}
          ask={view.ask}
          requested={view.requested}
          rule={view.rule}
        />
      )}
    </>
  );
}
