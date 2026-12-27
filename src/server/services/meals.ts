/** Daily meals: switching them on/off, guests, late requests, complaints and cancellations. */
import { and, between, desc, eq, gt, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  announcements,
  complaints,
  daySlots,
  guests,
  marks,
  meals,
  requests,
  type Member,
} from "@/db/schema";
import { cutoffStamp, patternAllows, SLOT_KEYS, type SlotKey } from "@/lib/meals";
import { addDays, dateRange, formatDay } from "@/lib/time";
import {
  assertOpen,
  getMember,
  isAdmin,
  listMembers,
  log,
  notify,
  requireActive,
  requireAdmin,
  type Ctx,
} from "../ctx";
import { activeOn, loadMenuData, resolveMenu, SKIPPED_NOTE, slotKey } from "../finalize";
import { clock, fail, justNow, newId, parse } from "../util";
import { approverIds, canApprove, loadDuty, requireApprover } from "./duty";
import { zDate, zId, zNote, zSlot } from "./schemas";

export type Entry = {
  memberId: string;
  eat: boolean;
  waived: boolean;
  guests: number;
  pendingGuests: number;
};

export type SlotView = {
  slot: SlotKey;
  label: string;
  foodId: string | null;
  foodName: string;
  units: number;
  cutoff: string;
  locked: boolean;
  cancelled: boolean;
  note: string | null;
  entries: Entry[];
  eating: number;
  guestCount: number;
};

export type DayView = { date: string; dutyId: string | null; slots: SlotView[] };

export async function getDays(ctx: Ctx, from: string, to: string): Promise<DayView[]> {
  const messId = ctx.mess.id;
  const dayRows = await ctx.db.select().from(daySlots).where(and(eq(daySlots.messId, messId), between(daySlots.date, from, to)));
  const markRows = await ctx.db.select().from(marks).where(and(eq(marks.messId, messId), between(marks.date, from, to)));
  const mealRows = await ctx.db.select().from(meals).where(and(eq(meals.messId, messId), between(meals.date, from, to)));
  const guestRows = await ctx.db
    .select()
    .from(guests)
    .where(and(eq(guests.messId, messId), between(guests.date, from, to), inArray(guests.status, ["approved", "pending"])));
  const duty = await loadDuty(ctx);
  const members = await listMembers(ctx);
  const { foodMap, routineMap } = await loadMenuData(ctx.db, messId);

  const rowMap = new Map(dayRows.map((r) => [slotKey(r.date, r.slot), r]));
  const markMap = new Map(markRows.map((m) => [`${m.memberId}|${slotKey(m.date, m.slot)}`, m.eat]));
  const mealMap = Map.groupBy(mealRows, (m) => slotKey(m.date, m.slot));
  const guestMap = Map.groupBy(guestRows, (g) => slotKey(g.date, g.slot));
  const order = new Map(members.map((m, i) => [m.id, i]));

  return dateRange(from, to).map((date) => {
    const slots: SlotView[] = [];
    for (const slot of SLOT_KEYS) {
      if (date < ctx.mess.startDate) break;
      const key = slotKey(date, slot);
      const cfg = ctx.mess.slots[slot];
      const row = rowMap.get(key);
      const recorded = mealMap.get(key) ?? [];
      if (!cfg.enabled && recorded.length === 0) continue;

      const finalized = !!row?.finalized;
      const menu = resolveMenu(ctx.mess, date, slot, row, routineMap, foodMap);
      const entries = new Map<string, Entry>();
      const entry = (memberId: string) => {
        let e = entries.get(memberId);
        if (!e) entries.set(memberId, (e = { memberId, eat: false, waived: false, guests: 0, pendingGuests: 0 }));
        return e;
      };
      if (finalized) {
        for (const m of recorded) Object.assign(entry(m.memberId), { eat: m.eat, waived: m.waived });
      } else {
        for (const m of members) {
          if (!activeOn(m, date)) continue;
          entry(m.id).eat = markMap.get(`${m.id}|${key}`) ?? patternAllows(m.pattern, slot, date);
        }
      }
      for (const g of guestMap.get(key) ?? []) {
        if (g.status === "approved") entry(g.memberId).guests += g.count;
        else entry(g.memberId).pendingGuests += g.count;
      }

      const list = [...entries.values()].sort((a, b) => order.get(a.memberId)! - order.get(b.memberId)!);
      const cancelled = !!row?.cancelled;
      slots.push({
        slot,
        label: cfg.label,
        foodId: menu.foodId,
        foodName: menu.name,
        units: menu.units,
        cutoff: cutoffStamp(date, cfg),
        locked: finalized || ctx.now.stamp >= cutoffStamp(date, cfg),
        cancelled,
        note: row?.note ?? null,
        entries: list,
        eating: cancelled ? 0 : list.filter((e) => e.eat && !e.waived).length,
        guestCount: cancelled ? 0 : list.reduce((a, e) => a + e.guests, 0),
      });
    }
    return { date, dutyId: duty.on(date), slots };
  });
}

async function dayRow(ctx: Ctx, date: string, slot: SlotKey) {
  const [row] = await ctx.db
    .select()
    .from(daySlots)
    .where(and(eq(daySlots.messId, ctx.mess.id), eq(daySlots.date, date), eq(daySlots.slot, slot)));
  return row;
}

async function slotState(ctx: Ctx, date: string, slot: SlotKey) {
  const cfg = ctx.mess.slots[slot];
  if (date < ctx.mess.startDate) fail("That is before the mess started");
  const row = await dayRow(ctx, date, slot);
  return {
    cfg,
    row,
    locked: !!row?.finalized || ctx.now.stamp >= cutoffStamp(date, cfg),
    cancelled: !!row?.cancelled,
  };
}

async function mealRow(ctx: Ctx, memberId: string, date: string, slot: SlotKey) {
  const [row] = await ctx.db
    .select()
    .from(meals)
    .where(and(eq(meals.memberId, memberId), eq(meals.date, date), eq(meals.slot, slot)));
  return row;
}

async function writeMeal(ctx: Ctx, memberId: string, date: string, slot: SlotKey, eat: boolean) {
  await ctx.db
    .insert(meals)
    .values({ messId: ctx.mess.id, memberId, date, slot, eat })
    .onConflictDoUpdate({ target: [meals.memberId, meals.date, meals.slot], set: { eat, waived: false } });
}

const onOff = (eat: boolean) => (eat ? "ON" : "OFF");

const setSchema = z.object({
  memberId: zId.optional(),
  dates: z.array(zDate).min(1, "Pick at least one day").max(124),
  slots: z.array(zSlot).min(1, "Pick at least one meal"),
  eat: z.boolean(),
});

/** Switch meals on or off for one or many days. Locked meals are left untouched and counted. */
export async function setMeals(ctx: Ctx, input: unknown): Promise<{ changed: number; locked: number }> {
  requireActive(ctx);
  const data = parse(setSchema, input);
  let target: Member = ctx.me;
  if (data.memberId && data.memberId !== ctx.me.id) {
    requireAdmin(ctx);
    target = await getMember(ctx, data.memberId);
  }
  const dates = [...new Set(data.dates)].sort();
  if (dates[0] < ctx.mess.startDate) fail("Some days are before the mess started");
  if (dates.at(-1)! > addDays(ctx.now.date, 124)) fail("You can plan up to four months ahead");
  const slots = [...new Set(data.slots)].filter((s) => ctx.mess.slots[s].enabled);

  const done = await ctx.db
    .select()
    .from(daySlots)
    .where(and(eq(daySlots.messId, ctx.mess.id), between(daySlots.date, dates[0], dates.at(-1)!), eq(daySlots.finalized, true)));
  const finalized = new Set(done.map((r) => slotKey(r.date, r.slot)));

  const values: (typeof marks.$inferInsert)[] = [];
  let locked = 0;
  for (const date of dates) {
    if (!activeOn(target, date)) continue;
    for (const slot of slots) {
      if (finalized.has(slotKey(date, slot)) || ctx.now.stamp >= cutoffStamp(date, ctx.mess.slots[slot])) locked++;
      else values.push({ messId: ctx.mess.id, memberId: target.id, date, slot, eat: data.eat });
    }
  }
  if (values.length) {
    await ctx.db
      .insert(marks)
      .values(values)
      .onConflictDoUpdate({ target: [marks.memberId, marks.date, marks.slot], set: { eat: sql`excluded.eat` } });
    const changedDates = [...new Set(values.map((v) => v.date))];
    const when =
      changedDates.length === 1
        ? formatDay(changedDates[0])
        : `${changedDates.length} days (${formatDay(changedDates[0])} to ${formatDay(changedDates.at(-1)!)})`;
    const what = slots.map((s) => ctx.mess.slots[s].label).join(", ");
    const whose = target.id === ctx.me.id ? "" : ` for ${target.name}`;
    await log(ctx, `${ctx.me.name} turned ${onOff(data.eat)} ${what}${whose}: ${when}`);
  }
  return { changed: values.length, locked };
}

/** Admin fix for a meal that is already locked. */
export async function correctMeal(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(z.object({ memberId: zId, date: zDate, slot: zSlot, eat: z.boolean() }), input);
  const target = await getMember(ctx, data.memberId);
  const state = await slotState(ctx, data.date, data.slot);
  if (!state.locked) fail("This meal is not locked yet, so use the normal switch");
  if (state.cancelled) fail("This meal is cancelled");
  if (!activeOn(target, data.date)) fail(`${target.name} was not in the mess on that day`);
  assertOpen(ctx, data.date);
  await writeMeal(ctx, target.id, data.date, data.slot, data.eat);
  const what = `${state.cfg.label}, ${formatDay(data.date)}`;
  await log(ctx, `${ctx.me.name} corrected ${target.name}'s meal to ${onOff(data.eat)} (${what})`);
  await notify(ctx, [target.id], {
    title: `Your meal was set to ${onOff(data.eat)} by ${ctx.me.name}`,
    body: what,
    url: `/home?d=${data.date}`,
  });
}

const guestSchema = z.object({
  date: zDate,
  slot: zSlot,
  count: z.number().int().min(1, "At least one guest").max(20),
  note: zNote,
});

export async function addGuest(ctx: Ctx, input: unknown): Promise<{ status: "approved" | "pending" }> {
  requireActive(ctx);
  const data = parse(guestSchema, input);
  if (data.date < addDays(ctx.now.date, -1)) fail("Guest meals can only be added from yesterday onwards");
  if (data.date > addDays(ctx.now.date, 60)) fail("That is too far ahead");
  const state = await slotState(ctx, data.date, data.slot);
  if (!state.cfg.enabled) fail("That meal is not served in this mess");
  if (state.cancelled) fail("There is no cooking for that meal");
  if (!activeOn(ctx.me, data.date)) fail("You are not in the mess on that day");
  assertOpen(ctx, data.date);
  const [repeat] = await ctx.db
    .select({ id: guests.id })
    .from(guests)
    .where(
      and(
        eq(guests.memberId, ctx.me.id),
        eq(guests.date, data.date),
        eq(guests.slot, data.slot),
        eq(guests.count, data.count),
        inArray(guests.status, ["approved", "pending"]),
        gt(guests.createdAt, justNow()),
      ),
    )
    .limit(1);
  if (repeat) fail("That guest meal was just added");

  const status = state.locked ? "pending" : "approved";
  await ctx.db.insert(guests).values({
    id: newId(),
    messId: ctx.mess.id,
    memberId: ctx.me.id,
    date: data.date,
    slot: data.slot,
    count: data.count,
    note: data.note,
    status,
    createdAt: clock(),
  });
  const what = `${state.cfg.label}, ${formatDay(data.date)}`;
  const people = `${data.count} guest meal${data.count > 1 ? "s" : ""}`;
  await log(ctx, `${ctx.me.name} ${status === "pending" ? "requested" : "added"} ${people} (${what})`);
  await notify(ctx, await approverIds(ctx, data.date), {
    title: status === "pending" ? `${ctx.me.name} requests ${people}` : `${ctx.me.name} added ${people}`,
    body: data.note ? `${what}: ${data.note}` : what,
    url: status === "pending" ? "/requests" : `/home?d=${data.date}`,
  });
  return { status };
}

export async function cancelGuest(ctx: Ctx, input: unknown) {
  const data = parse(z.object({ id: zId }), input);
  const [guest] = await ctx.db.select().from(guests).where(and(eq(guests.id, data.id), eq(guests.messId, ctx.mess.id)));
  if (!guest) fail("Guest meal not found");
  if (guest.status === "cancelled" || guest.status === "rejected") return;
  if (guest.memberId !== ctx.me.id) requireAdmin(ctx);
  else {
    requireActive(ctx);
    if (guest.status === "approved" && !isAdmin(ctx) && (await slotState(ctx, guest.date, guest.slot)).locked) {
      fail("That meal is already being cooked. Ask an admin to remove it.");
    }
  }
  assertOpen(ctx, guest.date);
  await ctx.db.update(guests).set({ status: "cancelled" }).where(eq(guests.id, guest.id));
  const what = `${ctx.mess.slots[guest.slot].label}, ${formatDay(guest.date)}`;
  await log(ctx, `${ctx.me.name} cancelled ${guest.count} guest meal(s) (${what})`);
  await notify(ctx, [...(await approverIds(ctx, guest.date)), guest.memberId], {
    title: `${guest.count} guest meal(s) cancelled`,
    body: what,
    url: `/home?d=${guest.date}`,
  });
}

const decisionSchema = z.object({ id: zId, approve: z.boolean(), note: zNote });

/** Nothing may be approved for a day the member is no longer (or not yet) in the mess. */
async function assertStillThere(ctx: Ctx, memberId: string, date: string) {
  const member = await getMember(ctx, memberId);
  if (!activeOn(member, date)) fail(`${member.name} is not in the mess on that day. Reject it instead.`);
}

export async function decideGuest(ctx: Ctx, input: unknown) {
  const data = parse(decisionSchema, input);
  const [guest] = await ctx.db.select().from(guests).where(and(eq(guests.id, data.id), eq(guests.messId, ctx.mess.id)));
  if (!guest || guest.status !== "pending") fail("This request is no longer pending");
  await requireApprover(ctx, guest.date, guest.memberId);
  if (data.approve) {
    assertOpen(ctx, guest.date);
    await assertStillThere(ctx, guest.memberId, guest.date);
  }
  await ctx.db
    .update(guests)
    .set({ status: data.approve ? "approved" : "rejected", decidedBy: ctx.me.id, decisionNote: data.note })
    .where(eq(guests.id, guest.id));
  const requester = await getMember(ctx, guest.memberId);
  const what = `${ctx.mess.slots[guest.slot].label}, ${formatDay(guest.date)}`;
  const verb = data.approve ? "approved" : "rejected";
  await log(ctx, `${ctx.me.name} ${verb} ${requester.name}'s guest meal (${what})`);
  await notify(ctx, [guest.memberId], {
    title: `Guest meal ${verb}`,
    body: data.note ? `${what}: ${data.note}` : what,
    url: "/requests",
  });
}

const changeSchema = z.object({ date: zDate, slot: zSlot, wantEat: z.boolean(), reason: zNote });

/** After the cutoff a member can only ask. The market person or an admin decides. */
export async function requestChange(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(changeSchema, input);
  if (data.date < ctx.now.date) fail("That day has passed. Use a complaint if you did not get your meal.");
  const state = await slotState(ctx, data.date, data.slot);
  if (!state.cfg.enabled) fail("That meal is not served in this mess");
  if (!state.locked) fail("This meal is not locked, so you can change it yourself");
  if (state.cancelled) fail("There is no cooking for that meal");
  const current = await mealRow(ctx, ctx.me.id, data.date, data.slot);
  if ((!!current && current.eat && !current.waived) === data.wantEat) fail(`Your meal is already ${onOff(data.wantEat)}`);
  const [pending] = await ctx.db
    .select()
    .from(requests)
    .where(
      and(
        eq(requests.memberId, ctx.me.id),
        eq(requests.date, data.date),
        eq(requests.slot, data.slot),
        eq(requests.status, "pending"),
      ),
    );
  if (pending) fail("You already sent a request for this meal");

  await ctx.db.insert(requests).values({
    id: newId(),
    messId: ctx.mess.id,
    memberId: ctx.me.id,
    date: data.date,
    slot: data.slot,
    wantEat: data.wantEat,
    reason: data.reason,
    status: "pending",
    createdAt: clock(),
  });
  const what = `${state.cfg.label}, ${formatDay(data.date)}`;
  await log(ctx, `${ctx.me.name} asked to turn ${onOff(data.wantEat)} ${what} after the cutoff`);
  await notify(ctx, await approverIds(ctx, data.date), {
    title: `${ctx.me.name} wants to turn ${onOff(data.wantEat)} a meal`,
    body: data.reason ? `${what}: ${data.reason}` : what,
    url: "/requests",
  });
}

export async function decideRequest(ctx: Ctx, input: unknown) {
  const data = parse(decisionSchema, input);
  const [request] = await ctx.db
    .select()
    .from(requests)
    .where(and(eq(requests.id, data.id), eq(requests.messId, ctx.mess.id)));
  if (!request || request.status !== "pending") fail("This request is no longer pending");
  await requireApprover(ctx, request.date, request.memberId);
  if (data.approve) {
    assertOpen(ctx, request.date);
    await assertStillThere(ctx, request.memberId, request.date);
    await writeMeal(ctx, request.memberId, request.date, request.slot, request.wantEat);
  }
  await ctx.db
    .update(requests)
    .set({ status: data.approve ? "approved" : "rejected", decidedBy: ctx.me.id, decisionNote: data.note })
    .where(eq(requests.id, request.id));
  const requester = await getMember(ctx, request.memberId);
  const what = `${ctx.mess.slots[request.slot].label}, ${formatDay(request.date)}`;
  const verb = data.approve ? "approved" : "rejected";
  await log(ctx, `${ctx.me.name} ${verb} ${requester.name}'s request (${what})`);
  await notify(ctx, [request.memberId], {
    title: `Your meal request was ${verb}`,
    body: data.note ? `${what}: ${data.note}` : what,
    url: "/requests",
  });
}

export async function cancelRequest(ctx: Ctx, input: unknown) {
  const data = parse(z.object({ id: zId }), input);
  await ctx.db
    .update(requests)
    .set({ status: "cancelled" })
    .where(and(eq(requests.id, data.id), eq(requests.memberId, ctx.me.id), eq(requests.status, "pending")));
}

const complaintSchema = z.object({
  date: zDate,
  slot: zSlot,
  message: z.string().trim().min(3, "Tell what happened").max(300),
});

export async function fileComplaint(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(complaintSchema, input);
  if (data.date > ctx.now.date) fail("That day has not come yet");
  if (data.date < addDays(ctx.now.date, -7)) fail("Complaints are only accepted within 7 days");
  const state = await slotState(ctx, data.date, data.slot);
  if (!state.locked) fail("This meal is not locked yet, so you can simply turn it off");
  const record = await mealRow(ctx, ctx.me.id, data.date, data.slot);
  if (state.cancelled || !record?.eat || record.waived) fail("That meal was not counted for you");
  const [open] = await ctx.db
    .select()
    .from(complaints)
    .where(
      and(
        eq(complaints.memberId, ctx.me.id),
        eq(complaints.date, data.date),
        eq(complaints.slot, data.slot),
        eq(complaints.status, "open"),
      ),
    );
  if (open) fail("You already complained about this meal");

  await ctx.db.insert(complaints).values({
    id: newId(),
    messId: ctx.mess.id,
    memberId: ctx.me.id,
    date: data.date,
    slot: data.slot,
    message: data.message,
    status: "open",
    createdAt: clock(),
  });
  const what = `${state.cfg.label}, ${formatDay(data.date)}`;
  await log(ctx, `${ctx.me.name} complained about not getting ${what}`);
  await notify(ctx, "admins", { title: `${ctx.me.name} did not get a meal`, body: `${what}: ${data.message}`, url: "/requests" });
}

export async function decideComplaint(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(z.object({ id: zId, accept: z.boolean(), response: zNote }), input);
  const [complaint] = await ctx.db
    .select()
    .from(complaints)
    .where(and(eq(complaints.id, data.id), eq(complaints.messId, ctx.mess.id)));
  if (!complaint || complaint.status !== "open") fail("This complaint was already handled");
  if (data.accept) {
    assertOpen(ctx, complaint.date);
    await ctx.db
      .update(meals)
      .set({ waived: true })
      .where(and(eq(meals.memberId, complaint.memberId), eq(meals.date, complaint.date), eq(meals.slot, complaint.slot)));
  }
  await ctx.db
    .update(complaints)
    .set({ status: data.accept ? "accepted" : "rejected", decidedBy: ctx.me.id, response: data.response })
    .where(eq(complaints.id, complaint.id));
  const owner = await getMember(ctx, complaint.memberId);
  const what = `${ctx.mess.slots[complaint.slot].label}, ${formatDay(complaint.date)}`;
  await log(ctx, `${ctx.me.name} ${data.accept ? "accepted" : "rejected"} ${owner.name}'s complaint (${what})`);
  await notify(ctx, [complaint.memberId], {
    title: data.accept ? "Complaint accepted: meal not counted" : "Complaint rejected",
    body: data.response ? `${what}: ${data.response}` : what,
    url: "/requests",
  });
}

async function writeCancelled(ctx: Ctx, date: string, slot: SlotKey, cancelled: boolean, note: string | null) {
  await ctx.db
    .insert(daySlots)
    .values({ messId: ctx.mess.id, date, slot, cancelled, note })
    .onConflictDoUpdate({ target: [daySlots.messId, daySlots.date, daySlots.slot], set: { cancelled, note } });
}

async function addAnnouncement(ctx: Ctx, type: "maid" | "menu" | "general", date: string, title: string, body: string | null) {
  await ctx.db
    .insert(announcements)
    .values({ id: newId(), messId: ctx.mess.id, authorId: ctx.me.id, type, date, title, body, createdAt: clock() });
}

const maidSchema = z.object({
  date: zDate,
  slots: z.array(zSlot),
  cancelMeals: z.boolean(),
  note: zNote,
});

/** Anyone can report that the maid is not coming; only approvers can stop the meals being counted. */
export async function announceMaid(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(maidSchema, input);
  if (data.date < ctx.now.date || data.date > addDays(ctx.now.date, 14)) fail("Pick a day within the next two weeks");
  const slots = data.slots.filter((s) => ctx.mess.slots[s].enabled);
  const labels = slots.map((s) => ctx.mess.slots[s].label).join(", ");
  if (data.cancelMeals) {
    await requireApprover(ctx, data.date);
    if (!slots.length) fail("Pick which meals will not be cooked");
    assertOpen(ctx, data.date);
    for (const slot of slots) await writeCancelled(ctx, data.date, slot, true, "Maid not coming");
  }
  const title = `Maid is not coming on ${formatDay(data.date)}`;
  const effect = data.cancelMeals ? `${labels} cancelled and not counted.` : "Meals are still counted.";
  const body = data.note ? `${effect} ${data.note}` : effect;
  await addAnnouncement(ctx, "maid", data.date, title, body);
  await log(ctx, `${ctx.me.name}: ${title}. ${effect}`);
  await notify(ctx, "all", { title, body, url: `/home?d=${data.date}` });
}

export async function setSlotCancelled(ctx: Ctx, input: unknown) {
  const data = parse(z.object({ date: zDate, slot: zSlot, cancelled: z.boolean(), note: zNote }), input);
  await requireApprover(ctx, data.date);
  if (!isAdmin(ctx) && data.date < ctx.now.date) fail("Only an admin can change past days");
  const state = await slotState(ctx, data.date, data.slot);
  if (state.cancelled === data.cancelled) return;
  if (!data.cancelled && state.row?.note === SKIPPED_NOTE) fail("This meal was over before counting started");
  assertOpen(ctx, data.date);
  await writeCancelled(ctx, data.date, data.slot, data.cancelled, data.cancelled ? (data.note ?? "Cancelled") : null);
  const what = `${state.cfg.label}, ${formatDay(data.date)}`;
  const title = data.cancelled ? `${what} is cancelled` : `${what} is back on`;
  await log(ctx, `${ctx.me.name}: ${title}`);
  await notify(ctx, "all", { title, body: data.note ?? undefined, url: `/home?d=${data.date}` });
}

export async function announce(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(z.object({ title: z.string().trim().min(2, "Write a message").max(80), body: zNote }), input);
  await addAnnouncement(ctx, "general", ctx.now.date, data.title, data.body);
  await log(ctx, `${ctx.me.name} announced: ${data.title}`);
  await notify(ctx, "all", { title: data.title, body: data.body ?? `From ${ctx.me.name}`, url: "/home" });
}

export async function getAnnouncements(ctx: Ctx, date: string) {
  return ctx.db
    .select()
    .from(announcements)
    .where(and(eq(announcements.messId, ctx.mess.id), eq(announcements.date, date)))
    .orderBy(desc(announcements.createdAt))
    .limit(10);
}

/** Things waiting for the signed-in member's decision. */
export async function getPending(ctx: Ctx) {
  const pendingRequests = await ctx.db
    .select()
    .from(requests)
    .where(and(eq(requests.messId, ctx.mess.id), eq(requests.status, "pending")))
    .orderBy(requests.createdAt);
  const pendingGuests = await ctx.db
    .select()
    .from(guests)
    .where(and(eq(guests.messId, ctx.mess.id), eq(guests.status, "pending")))
    .orderBy(guests.createdAt);
  const openComplaints = isAdmin(ctx)
    ? await ctx.db
        .select()
        .from(complaints)
        .where(and(eq(complaints.messId, ctx.mess.id), eq(complaints.status, "open")))
        .orderBy(complaints.createdAt)
    : [];
  const allowed = new Map<string, boolean>();
  for (const date of new Set([...pendingRequests, ...pendingGuests].map((r) => r.date))) {
    allowed.set(date, await canApprove(ctx, date));
  }
  const decidable = (r: { date: string; memberId: string }) =>
    allowed.get(r.date) && (isAdmin(ctx) || r.memberId !== ctx.me.id);
  return {
    requests: pendingRequests.filter(decidable),
    guests: pendingGuests.filter(decidable),
    complaints: openComplaints,
  };
}

export async function getMyDay(ctx: Ctx, date: string) {
  const me = ctx.me.id;
  return {
    guests: await ctx.db
      .select()
      .from(guests)
      .where(and(eq(guests.memberId, me), eq(guests.date, date), inArray(guests.status, ["approved", "pending"])))
      .orderBy(guests.createdAt),
    requests: await ctx.db
      .select()
      .from(requests)
      .where(and(eq(requests.memberId, me), eq(requests.date, date), eq(requests.status, "pending"))),
    complaints: await ctx.db
      .select()
      .from(complaints)
      .where(and(eq(complaints.memberId, me), eq(complaints.date, date), eq(complaints.status, "open"))),
  };
}

export async function getHistory(ctx: Ctx) {
  const since = addDays(ctx.now.date, -45);
  const messId = ctx.mess.id;
  return {
    requests: await ctx.db
      .select()
      .from(requests)
      .where(and(eq(requests.messId, messId), gte(requests.date, since)))
      .orderBy(desc(requests.createdAt))
      .limit(40),
    guests: await ctx.db
      .select()
      .from(guests)
      .where(and(eq(guests.messId, messId), gte(guests.date, since)))
      .orderBy(desc(guests.createdAt))
      .limit(40),
    complaints: await ctx.db
      .select()
      .from(complaints)
      .where(and(eq(complaints.messId, messId), gte(complaints.date, since)))
      .orderBy(desc(complaints.createdAt))
      .limit(40),
  };
}
