/** Who does the market (bazar) on which day. */
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { dutyDates, dutyWeekly } from "@/db/schema";
import { formatDay, weekdayOf } from "@/lib/time";
import { isActive, isAdmin, listMembers, log, notify, requireAdmin, type Ctx } from "../ctx";
import { fail, parse } from "../util";
import { activeOn } from "../finalize";
import { zDate, zId } from "./schemas";

export async function loadDuty(ctx: Ctx) {
  const weekly = await ctx.db.select().from(dutyWeekly).where(eq(dutyWeekly.messId, ctx.mess.id));
  const dated = await ctx.db.select().from(dutyDates).where(eq(dutyDates.messId, ctx.mess.id));
  const members = await listMembers(ctx);
  const byId = new Map(members.map((m) => [m.id, m]));
  const weeklyMap = new Map(weekly.map((w) => [w.weekday, w.memberId]));
  const dateMap = new Map(dated.map((d) => [d.date, d.memberId]));

  return {
    weeklyMap,
    isSwapped: (date: string) => dateMap.has(date),
    on(date: string): string | null {
      const id = dateMap.get(date) ?? weeklyMap.get(weekdayOf(date));
      const member = id ? byId.get(id) : undefined;
      return member && activeOn(member, date) ? member.id : null;
    },
  };
}

export async function dutyFor(ctx: Ctx, date: string): Promise<string | null> {
  return (await loadDuty(ctx)).on(date);
}

/**
 * The menu of a day belongs to whoever shops that day. If nobody does, an admin looks after it.
 * Everyone else asks for a change and the mess votes.
 */
export async function canChangeMenu(ctx: Ctx, date: string): Promise<boolean> {
  if (!isActive(ctx)) return false;
  const duty = await dutyFor(ctx, date);
  return duty === ctx.me.id || (!duty && isAdmin(ctx));
}

/** Admins plus that day's market person. */
export async function approverIds(ctx: Ctx, date: string): Promise<(string | null)[]> {
  const members = await listMembers(ctx);
  return [await dutyFor(ctx, date), ...members.filter((m) => m.role === "admin").map((m) => m.id)];
}

export async function canApprove(ctx: Ctx, date: string): Promise<boolean> {
  return isAdmin(ctx) || (isActive(ctx) && (await dutyFor(ctx, date)) === ctx.me.id);
}

/** `ownerId` = whose request is being decided. Only an admin may decide their own. */
export async function requireApprover(ctx: Ctx, date: string, ownerId?: string) {
  if (!(await canApprove(ctx, date))) fail("Only an admin or that day's market person can do this");
  if (ownerId === ctx.me.id && !isAdmin(ctx)) fail("Ask an admin to decide your own request");
}

const weeklySchema = z.object({
  duty: z.array(z.object({ weekday: z.number().int().min(0).max(6), memberId: zId.nullable() })).max(7),
});

export async function saveWeeklyDuty(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(weeklySchema, input);
  const members = await listMembers(ctx);
  const before = await loadDuty(ctx);
  const newlyAssigned = new Set<string>();

  for (const { weekday, memberId } of data.duty) {
    if (memberId && !members.some((m) => m.id === memberId && !m.leftDate)) fail("Member not found");
    if ((before.weeklyMap.get(weekday) ?? null) === memberId) continue;
    await ctx.db.delete(dutyWeekly).where(and(eq(dutyWeekly.messId, ctx.mess.id), eq(dutyWeekly.weekday, weekday)));
    if (memberId) {
      await ctx.db.insert(dutyWeekly).values({ messId: ctx.mess.id, weekday, memberId });
      newlyAssigned.add(memberId);
    }
  }
  await log(ctx, `${ctx.me.name} updated the weekly market schedule`);
  if (newlyAssigned.size) {
    await notify(ctx, [...newlyAssigned], { title: "Your market days have changed", url: "/menu#market" });
  }
}

/** Give one date to someone else. Admins only. memberId = null goes back to the weekly schedule. */
export async function setDateDuty(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(z.object({ date: zDate, memberId: zId.nullable() }), input);
  if (data.date < ctx.now.date) fail("That day has already passed");
  const members = await listMembers(ctx);
  const target = data.memberId ? members.find((m) => m.id === data.memberId) : null;
  if (data.memberId && (!target || !activeOn(target, data.date))) fail("Member not found");

  await ctx.db.delete(dutyDates).where(and(eq(dutyDates.messId, ctx.mess.id), eq(dutyDates.date, data.date)));
  if (data.memberId) {
    await ctx.db.insert(dutyDates).values({ messId: ctx.mess.id, date: data.date, memberId: data.memberId });
  }
  const nowId = await dutyFor(ctx, data.date);
  const nowName = members.find((m) => m.id === nowId)?.name ?? "nobody";
  await log(ctx, `${ctx.me.name} set market duty on ${formatDay(data.date)} to ${nowName}`);
  await notify(ctx, [nowId], { title: `You have market duty on ${formatDay(data.date)}`, url: `/home?d=${data.date}` });
}
