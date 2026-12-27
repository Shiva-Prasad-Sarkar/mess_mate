/** Creating a mess, joining it, members and mess settings. */
import { and, eq, gt, gte, isNull } from "drizzle-orm";
import { z } from "zod";
import {
  daySlots,
  dutyDates,
  dutyWeekly,
  expenses,
  foods,
  guests,
  marks,
  meals,
  members,
  menuRequests,
  messes,
  requests,
  resetTokens,
  routine,
  type Member,
} from "@/db/schema";
import { cutoffStamp, enabledSlots, patternAllows, type Pattern, type SlotsConfig } from "@/lib/meals";
import { listPeriods, MAX_PERIOD_DAYS, periodEndFor, rollPeriods } from "@/lib/periods";
import { addDays, formatDate, formatRange, isValidTimeZone, localNow } from "@/lib/time";
import { nameSchema } from "../auth";
import {
  assertOpen,
  getMember,
  listMembers,
  lockMess,
  log,
  notify,
  requireActive,
  requireAdmin,
  rollOver,
  transaction,
  type Ctx,
} from "../ctx";
import { activeOn, chunks, sameSet, SKIPPED_NOTE } from "../finalize";
import { clock, fail, newId, newInviteCode, newToken, parse, sha256 } from "../util";
import { zDate, zId, zPattern, zSlot, zSlots, zUnits } from "./schemas";

const zMessName = z.string().trim().min(2, "Give your mess a name").max(50);
const zCurrency = z.string().trim().min(1).max(4);

const createSchema = z.object({
  name: zMessName,
  myName: nameSchema,
  myPattern: zPattern,
  currency: zCurrency,
  timezone: z.string().refine(isValidTimeZone, "Unknown time zone"),
  /** First day whose meals are counted. */
  startDate: zDate,
  /** Only matters when starting today: leave out meals whose cutoff has already passed. */
  skipPassedToday: z.boolean(),
  /** First final calculation date, repeating monthly on that day. Null = end of every month. */
  finalDate: zDate.nullable(),
  slots: zSlots,
  members: z.array(z.object({ name: nameSchema, pattern: zPattern })).max(40),
  foods: z
    .array(z.object({ key: z.string(), name: z.string().trim().min(1, "Every food needs a name").max(40), units: zUnits }))
    .max(100),
  routine: z.array(z.object({ weekday: z.number().int().min(0).max(6), slot: zSlot, foodKey: z.string() })).max(21),
  /** member: 0 = the creator, 1.. = members[member - 1] */
  duty: z.array(z.object({ weekday: z.number().int().min(0).max(6), member: z.number().int().min(0) })).max(7),
});

export type CreateMessInput = z.input<typeof createSchema>;

function assertUniqueNames(names: string[]) {
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (seen.has(key)) fail(`Two members are called "${name}". Give them different names.`);
    seen.add(key);
  }
}

/** Slots whose cutoff already passed are locked and left uncounted (used when a mess or meal type starts). */
async function skipLockedSlots(ctx: Pick<Ctx, "db" | "mess" | "now">, slots: SlotsConfig, keys: string[]) {
  for (const date of [ctx.now.date, addDays(ctx.now.date, 1)]) {
    for (const slot of enabledSlots(slots)) {
      if (!keys.includes(slot) || ctx.now.stamp < cutoffStamp(date, slots[slot])) continue;
      await ctx.db
        .insert(daySlots)
        .values({
          messId: ctx.mess.id,
          date,
          slot,
          finalized: true,
          cancelled: true,
          note: SKIPPED_NOTE,
          foodName: "",
          units: 0,
        })
        .onConflictDoNothing();
    }
  }
}

export async function createMess(userId: string, input: unknown): Promise<string> {
  const data = parse(createSchema, input);
  assertUniqueNames([data.myName, ...data.members.map((m) => m.name)]);

  return transaction(async (db, push) => {
    const now = localNow(data.timezone, clock());
    const { startDate, finalDate } = data;
    if (startDate < addDays(now.date, -366)) fail("The start date can be at most a year back");
    if (startDate > addDays(now.date, 62)) fail("The start date can be at most two months ahead");
    if (finalDate) checkFinalDate(finalDate, startDate, now.date);
    const closeDay = finalDate ? Number(finalDate.slice(8)) : null;
    // Calculations that are already over (an early start date) go straight into the history.
    const { periodEnd, periodEnds } = rollPeriods({ startDate, closeDay, periodEnd: finalDate, periodEnds: [] }, now.date);
    const [mess] = await db
      .insert(messes)
      .values({
        id: newId(),
        name: data.name,
        currency: data.currency,
        timezone: data.timezone,
        inviteCode: newInviteCode(),
        slots: data.slots,
        startDate,
        finalizedDate: addDays(startDate, -1),
        closeDay,
        periodEnd,
        periodEnds,
      })
      .returning();

    const base = clock().getTime();
    const people = [{ name: data.myName, pattern: data.myPattern }, ...data.members];
    const memberRows = people.map((p, i) => ({
      id: newId(),
      messId: mess.id,
      userId: i === 0 ? userId : null,
      name: p.name,
      role: (i === 0 ? "admin" : "member") as "admin" | "member",
      pattern: p.pattern,
      joinedDate: startDate,
      createdAt: new Date(base + i), // keeps the order they were typed in
    }));
    await db.insert(members).values(memberRows);

    const foodIds = new Map(data.foods.map((f) => [f.key, newId()]));
    if (data.foods.length) {
      await db
        .insert(foods)
        .values(data.foods.map((f) => ({ id: foodIds.get(f.key)!, messId: mess.id, name: f.name, units: f.units })));
    }
    const cells = data.routine.filter((r) => foodIds.has(r.foodKey));
    if (cells.length) {
      await db
        .insert(routine)
        .values(cells.map((r) => ({ messId: mess.id, weekday: r.weekday, slot: r.slot, foodId: foodIds.get(r.foodKey)! })))
        .onConflictDoNothing();
    }
    const duty = data.duty.filter((d) => memberRows[d.member]);
    if (duty.length) {
      await db
        .insert(dutyWeekly)
        .values(duty.map((d) => ({ messId: mess.id, weekday: d.weekday, memberId: memberRows[d.member].id })))
        .onConflictDoNothing();
    }

    if (startDate === now.date && data.skipPassedToday) {
      await skipLockedSlots({ db, mess, now }, data.slots, enabledSlots(data.slots));
    }
    await lockMess(db, mess.id, push);
    await log({ db, mess, me: memberRows[0] as Member, now, userId, push: [] }, `${data.myName} created the mess`);
    return mess.id;
  });
}

/** The latest final calculation date allowed for a period that begins on `start`. */
export const latestFinalDate = (start: string, today: string) => addDays(start > today ? start : today, MAX_PERIOD_DAYS);

function checkFinalDate(date: string, start: string, today: string) {
  if (date < start) fail(`The final calculation date must be ${formatDate(start)} or later`);
  if (date > latestFinalDate(start, today)) fail("Pick a final calculation date within three months");
}

const zCode = z
  .string()
  .max(40)
  .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ""));

export async function getInvite(code: unknown) {
  const inviteCode = parse(zCode, code);
  return transaction(async (db) => {
    const [mess] = await db.select().from(messes).where(eq(messes.inviteCode, inviteCode));
    if (!mess) return null;
    const list = await db.select().from(members).where(eq(members.messId, mess.id)).orderBy(members.createdAt, members.id);
    return {
      messId: mess.id,
      messName: mess.name,
      code: mess.inviteCode,
      slots: mess.slots,
      memberCount: list.filter((m) => !m.leftDate).length,
      unclaimed: list.filter((m) => !m.userId && !m.leftDate).map((m) => ({ id: m.id, name: m.name })),
    };
  });
}

const joinSchema = z.union([
  z.object({ code: zCode, claimId: zId }),
  z.object({ code: zCode, name: nameSchema, pattern: zPattern }),
]);

export async function joinMess(userId: string, input: unknown): Promise<string> {
  const data = parse(joinSchema, input);
  return transaction(async (db, push) => {
    const [found] = await db.select().from(messes).where(eq(messes.inviteCode, data.code));
    if (!found) fail("That invite code is not valid");
    const { mess, now } = await lockMess(db, found.id, push);

    const [existing] = await db
      .select()
      .from(members)
      .where(and(eq(members.messId, mess.id), eq(members.userId, userId)));
    let me: Member;
    if (existing) {
      if (!existing.leftDate) return mess.id;
      fail("You are no longer in this mess. Ask an admin to bring you back from the Members screen.");
    } else if ("claimId" in data) {
      const [claimed] = await db
        .update(members)
        .set({ userId })
        .where(and(eq(members.id, data.claimId), eq(members.messId, mess.id), isNull(members.userId), isNull(members.leftDate)))
        .returning();
      if (!claimed) fail("Someone already joined with that name. Refresh and try again.");
      me = claimed;
    } else {
      const list = await db.select().from(members).where(eq(members.messId, mess.id));
      if (list.some((m) => !m.leftDate && m.name.toLowerCase() === data.name.toLowerCase())) {
        fail(`There is already a member called "${data.name}". Pick them from the list or use another name.`);
      }
      [me] = await db
        .insert(members)
        .values({
          id: newId(),
          messId: mess.id,
          userId,
          name: data.name,
          role: "member",
          pattern: data.pattern,
          joinedDate: now.date,
          createdAt: clock(),
        })
        .returning();
    }

    const ctx: Ctx = { db, userId, mess, me, now, push };
    await log(ctx, `${me.name} joined the mess`);
    await notify(ctx, "admins", { title: `${me.name} joined the mess`, url: "/members" });
    return mess.id;
  });
}

const memberSchema = z.object({ name: nameSchema, pattern: zPattern });

/**
 * Keeps "shared by everyone" costs true when someone's dates are changed after the fact.
 * A split that was picked by hand (not the whole mess of that day) is left alone.
 */
async function resplitCommon(ctx: Ctx, list: Member[], memberId: string, from: string, include: boolean) {
  const rows = await ctx.db
    .select()
    .from(expenses)
    .where(and(eq(expenses.messId, ctx.mess.id), eq(expenses.category, "common"), isNull(expenses.deletedAt), gte(expenses.date, from)));
  let changed = 0;
  for (const row of rows) {
    const split = row.splitIds ?? [];
    const everyone = list.filter((m) => activeOn(m, row.date) && (!include || m.id !== memberId)).map((m) => m.id);
    if (!sameSet(split, everyone)) continue;
    const next = include ? [...split, memberId] : split.filter((id) => id !== memberId);
    if (!next.length || next.length === split.length) continue;
    await ctx.db.update(expenses).set({ splitIds: next }).where(eq(expenses.id, row.id));
    changed++;
  }
  return changed;
}

/** Gives a member who joined earlier their usual meals for the days already locked. */
async function countPastMeals(ctx: Ctx, memberId: string, pattern: Pattern, from: string) {
  const done = await ctx.db
    .select()
    .from(daySlots)
    .where(and(eq(daySlots.messId, ctx.mess.id), eq(daySlots.finalized, true), gte(daySlots.date, from)));
  const values = done.map((s) => ({
    messId: ctx.mess.id,
    memberId,
    date: s.date,
    slot: s.slot,
    eat: patternAllows(pattern, s.slot, s.date),
  }));
  for (const part of chunks(values)) await ctx.db.insert(meals).values(part).onConflictDoNothing();
}

export async function addMember(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(memberSchema.extend({ joinedDate: zDate.optional() }), input);
  const list = await listMembers(ctx);
  assertUniqueNames([...list.filter((m) => !m.leftDate).map((m) => m.name), data.name]);
  const firstDay = ctx.now.date > ctx.mess.startDate ? ctx.now.date : ctx.mess.startDate;
  const joinedDate = data.joinedDate ?? firstDay;
  if (joinedDate < ctx.mess.startDate) fail(`The mess started on ${formatDate(ctx.mess.startDate)}`);
  if (joinedDate > addDays(firstDay, 31)) fail("The joining date can be at most a month ahead");
  const earlier = joinedDate < ctx.now.date;
  if (earlier) assertOpen(ctx, joinedDate);

  const id = newId();
  await ctx.db.insert(members).values({
    id,
    messId: ctx.mess.id,
    name: data.name,
    role: "member",
    pattern: data.pattern,
    joinedDate,
    createdAt: clock(),
  });
  let resplit = 0;
  if (earlier) {
    await countPastMeals(ctx, id, data.pattern, joinedDate);
    resplit = await resplitCommon(ctx, await listMembers(ctx), id, joinedDate, true);
  }
  const since = earlier ? ` from ${formatDate(joinedDate)}` : "";
  const costs = resplit ? `, sharing ${resplit} common cost(s)` : "";
  await log(ctx, `${ctx.me.name} added ${data.name}${since}${costs}`);
}

export async function updateMember(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(memberSchema.extend({ memberId: zId }), input);
  const target = await getMember(ctx, data.memberId);
  if (target.id !== ctx.me.id) requireAdmin(ctx);
  if (target.name !== data.name) {
    const list = await listMembers(ctx);
    assertUniqueNames([...list.filter((m) => !m.leftDate && m.id !== target.id).map((m) => m.name), data.name]);
  }
  await ctx.db.update(members).set({ name: data.name, pattern: data.pattern }).where(eq(members.id, target.id));
  await log(ctx, `${ctx.me.name} updated ${data.name}'s default meals`);
}

async function otherAdminExists(ctx: Ctx, memberId: string) {
  const list = await listMembers(ctx);
  return list.some((m) => m.id !== memberId && m.role === "admin" && m.userId && !m.leftDate);
}

export async function setRole(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(z.object({ memberId: zId, role: z.enum(["admin", "member"]) }), input);
  const target = await getMember(ctx, data.memberId);
  if (data.role === "admin" && !target.userId) fail(`${target.name} has not joined the app yet`);
  if (data.role === "member" && !(await otherAdminExists(ctx, target.id))) {
    fail("Make someone else an admin first");
  }
  await ctx.db.update(members).set({ role: data.role }).where(eq(members.id, target.id));
  const what = data.role === "admin" ? "is now an admin" : "is no longer an admin";
  await log(ctx, `${target.name} ${what}`);
  await notify(ctx, [target.id], { title: `You ${data.role === "admin" ? "are now" : "are no longer"} a mess admin`, url: "/members" });
}

/** An admin removes someone, or a member leaves. Their history and balance stay. */
export async function removeMember(ctx: Ctx, input: unknown) {
  const data = parse(z.object({ memberId: zId, date: zDate.optional() }), input);
  const target = await getMember(ctx, data.memberId);
  if (target.id !== ctx.me.id) requireAdmin(ctx);
  else requireActive(ctx);
  if (target.leftDate) fail(`${target.name} has already left`);
  if (target.role === "admin" && !(await otherAdminExists(ctx, target.id))) {
    fail("Make someone else an admin before leaving");
  }
  // Someone whose first day has not come yet never counts at all.
  const notStarted = target.joinedDate > ctx.now.date;
  const date = notStarted ? addDays(target.joinedDate, -1) : (data.date ?? ctx.now.date);
  if (!notStarted && date > ctx.now.date) fail("The last day cannot be in the future");
  if (!notStarted && date < target.joinedDate) fail("The last day is before they joined");
  assertOpen(ctx, addDays(date, 1));
  await resplitCommon(ctx, await listMembers(ctx), target.id, addDays(date, 1), false);

  await ctx.db.update(members).set({ leftDate: date, role: "member" }).where(eq(members.id, target.id));
  await ctx.db.delete(marks).where(and(eq(marks.memberId, target.id), gt(marks.date, date)));
  if (date === ctx.now.date) {
    // Meals not yet locked today are switched off; locked ones were already cooked.
    for (const slot of enabledSlots(ctx.mess.slots)) {
      if (ctx.now.stamp >= cutoffStamp(date, ctx.mess.slots[slot])) continue;
      await ctx.db
        .insert(marks)
        .values({ messId: ctx.mess.id, memberId: target.id, date, slot, eat: false })
        .onConflictDoUpdate({ target: [marks.memberId, marks.date, marks.slot], set: { eat: false } });
    }
  }
  await ctx.db.delete(meals).where(and(eq(meals.memberId, target.id), gt(meals.date, date)));
  await ctx.db
    .update(guests)
    .set({ status: "cancelled" })
    .where(and(eq(guests.memberId, target.id), gt(guests.date, date)));
  await ctx.db
    .update(requests)
    .set({ status: "cancelled" })
    .where(and(eq(requests.memberId, target.id), eq(requests.status, "pending"), gt(requests.date, date)));
  await ctx.db
    .update(menuRequests)
    .set({ status: "withdrawn" })
    .where(and(eq(menuRequests.memberId, target.id), eq(menuRequests.status, "open")));
  await ctx.db.delete(dutyWeekly).where(eq(dutyWeekly.memberId, target.id));
  await ctx.db.delete(dutyDates).where(and(eq(dutyDates.memberId, target.id), gt(dutyDates.date, date)));
  await log(ctx, target.id === ctx.me.id ? `${target.name} left the mess` : `${ctx.me.name} removed ${target.name}`);
  await notify(ctx, "admins", { title: `${target.name} is no longer in the mess`, url: "/members" });
}

export async function restoreMember(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(z.object({ memberId: zId }), input);
  const target = await getMember(ctx, data.memberId);
  await ctx.db.update(members).set({ leftDate: null }).where(eq(members.id, target.id));
  // Removing them switched the rest of that day off; go back to their usual meals.
  await ctx.db.delete(marks).where(and(eq(marks.memberId, target.id), gte(marks.date, ctx.now.date)));
  await log(ctx, `${ctx.me.name} brought ${target.name} back`);
}

const settingsSchema = z.object({ name: zMessName, currency: zCurrency, slots: zSlots });

export async function updateSettings(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(settingsSchema, input);
  const before = ctx.mess.slots;
  const newlyEnabled = enabledSlots(data.slots).filter((s) => !before[s].enabled);
  if (newlyEnabled.length) await skipLockedSlots(ctx, data.slots, newlyEnabled);
  await ctx.db
    .update(messes)
    .set({ name: data.name, currency: data.currency, slots: data.slots })
    .where(eq(messes.id, ctx.mess.id));
  await log(ctx, `${ctx.me.name} changed mess settings`);
  if (JSON.stringify(before) !== JSON.stringify(data.slots)) {
    await notify(ctx, "all", { title: "Meal times or cutoffs changed", url: "/home" });
  }
}

export async function regenerateInvite(ctx: Ctx) {
  requireAdmin(ctx);
  await ctx.db.update(messes).set({ inviteCode: newInviteCode() }).where(eq(messes.id, ctx.mess.id));
  await log(ctx, `${ctx.me.name} made a new invite code`);
}

/** When the next final calculation happens. null = the last day of every month. */
export async function setFinalDate(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(z.object({ date: zDate.nullable() }), input);
  const { start } = listPeriods(ctx.mess).at(-1)!;
  const today = ctx.now.date;
  if (data.date) checkFinalDate(data.date, start, today);
  const closeDay = data.date ? Number(data.date.slice(8)) : null;
  const periodEnd = data.date ?? periodEndFor(start > today ? start : today, null);
  if (closeDay === ctx.mess.closeDay && periodEnd === ctx.mess.periodEnd) return;

  await ctx.db.update(messes).set({ closeDay, periodEnd }).where(eq(messes.id, ctx.mess.id));
  const repeats = closeDay === null ? "then at the end of every month" : `then every month on day ${closeDay}`;
  await log(ctx, `${ctx.me.name} set the final calculation to ${formatDate(periodEnd)}, ${repeats}`);
  await notify(ctx, "all", {
    title: `Final calculation: ${formatDate(periodEnd)}`,
    body: `${ctx.me.name} changed the date`,
    url: "/money",
  });
  // A date that has already passed finishes the period straight away.
  await rollOver(ctx.db, { ...ctx.mess, closeDay, periodEnd }, ctx.now, ctx.push);
}

/** Closing stops further edits to a finished period and everything before it. */
export async function setPeriodClosed(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(z.object({ end: zDate, closed: z.boolean() }), input);
  const index = ctx.mess.periodEnds.indexOf(data.end);
  if (index === -1) fail("You can close a period only after its final calculation date has passed");
  const current = ctx.mess.closedThrough;
  let closedThrough = current;
  if (data.closed) closedThrough = current && current > data.end ? current : data.end;
  else if (current && current >= data.end) closedThrough = ctx.mess.periodEnds[index - 1] ?? null;
  await ctx.db.update(messes).set({ closedThrough }).where(eq(messes.id, ctx.mess.id));

  const period = listPeriods(ctx.mess)[index];
  const range = formatRange(period.start, period.end);
  const verb = data.closed ? "closed" : "reopened";
  await log(ctx, `${ctx.me.name} ${verb} the accounts of ${range}`);
  await notify(ctx, "all", { title: `Accounts ${verb}`, body: range, url: `/money?p=${period.start}` });
}

/** One-time link an admin can hand to a member who forgot their password (no email service needed). */
export async function createResetToken(ctx: Ctx, input: unknown): Promise<string> {
  requireAdmin(ctx);
  const data = parse(z.object({ memberId: zId }), input);
  const target = await getMember(ctx, data.memberId);
  if (!target.userId) fail(`${target.name} has not joined yet`);
  const memberships = await ctx.db.select().from(members).where(eq(members.userId, target.userId));
  if (memberships.length > 1) fail(`${target.name} is also in another mess, so only they can change their password.`);
  const token = newToken();
  await ctx.db.delete(resetTokens).where(eq(resetTokens.userId, target.userId));
  await ctx.db.insert(resetTokens).values({
    tokenHash: sha256(token),
    userId: target.userId,
    expiresAt: new Date(clock().getTime() + 24 * 60 * 60 * 1000),
  });
  await log(ctx, `${ctx.me.name} created a password reset link for ${target.name}`);
  return token;
}
