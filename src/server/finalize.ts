/**
 * "Finalizing" turns a meal slot whose cutoff has passed into permanent records,
 * so later changes to defaults, menus or prices never rewrite history.
 * It runs lazily at the start of every mess operation, so no cron job is needed.
 */
import { and, between, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db";
import {
  daySlots,
  foods,
  marks,
  meals,
  members,
  messes,
  routine,
  type DaySlot,
  type Food,
  type Member,
  type Mess,
} from "@/db/schema";
import { cutoffStamp, enabledSlots, patternAllows, type SlotKey } from "@/lib/meals";
import { addDays, dateRange, weekdayOf, type LocalNow } from "@/lib/time";

export type Menu = { foodId: string | null; name: string; units: number };

export const slotKey = (date: string, slot: SlotKey) => `${date}|${slot}`;

/** Note on meals that were already over when the mess (or that meal) started being counted. */
export const SKIPPED_NOTE = "Before this meal started being counted";

export function resolveMenu(
  mess: Mess,
  date: string,
  slot: SlotKey,
  row: DaySlot | undefined,
  routineMap: Map<string, string>,
  foodMap: Map<string, Food>,
): Menu {
  if (row?.finalized) {
    return { foodId: row.overrideFoodId, name: row.foodName ?? "", units: row.units ?? mess.slots[slot].units };
  }
  const foodId = row?.overrideFoodId ?? routineMap.get(`${weekdayOf(date)}|${slot}`);
  const food = foodId ? foodMap.get(foodId) : undefined;
  return food
    ? { foodId: food.id, name: food.name, units: food.units }
    : { foodId: null, name: "", units: mess.slots[slot].units };
}

export function activeOn(member: Member, date: string): boolean {
  return member.joinedDate <= date && (!member.leftDate || date <= member.leftDate);
}

export const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

export async function loadMenuData(db: DB, messId: string) {
  const foodRows = await db.select().from(foods).where(eq(foods.messId, messId));
  const routineRows = await db.select().from(routine).where(eq(routine.messId, messId));
  return {
    foodMap: new Map(foodRows.map((f) => [f.id, f])),
    routineMap: new Map(routineRows.map((r) => [`${r.weekday}|${r.slot}`, r.foodId])),
  };
}

export function chunks<T>(list: T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export async function finalize(db: DB, mess: Mess, now: LocalNow): Promise<Mess> {
  const from = addDays(mess.finalizedDate, 1);
  const to = addDays(now.date, 1);
  if (from > to) return mess;

  const slots = enabledSlots(mess.slots);
  const rows = await db
    .select()
    .from(daySlots)
    .where(and(eq(daySlots.messId, mess.id), between(daySlots.date, from, to)));
  const rowMap = new Map(rows.map((r) => [slotKey(r.date, r.slot), r]));
  const done = new Set(rows.filter((r) => r.finalized).map((r) => slotKey(r.date, r.slot)));

  const due: { date: string; slot: SlotKey }[] = [];
  for (const date of dateRange(from, to)) {
    for (const slot of slots) {
      if (!done.has(slotKey(date, slot)) && now.stamp >= cutoffStamp(date, mess.slots[slot])) {
        due.push({ date, slot });
      }
    }
  }

  if (due.length > 0) {
    const memberRows = await db.select().from(members).where(eq(members.messId, mess.id));
    const { foodMap, routineMap } = await loadMenuData(db, mess.id);
    const dueDates = [...new Set(due.map((d) => d.date))];
    const markRows = await db
      .select()
      .from(marks)
      .where(and(eq(marks.messId, mess.id), inArray(marks.date, dueDates)));
    const markMap = new Map(markRows.map((m) => [`${m.memberId}|${slotKey(m.date, m.slot)}`, m.eat]));

    const slotValues: (typeof daySlots.$inferInsert)[] = [];
    const mealValues: (typeof meals.$inferInsert)[] = [];
    for (const { date, slot } of due) {
      const menu = resolveMenu(mess, date, slot, rowMap.get(slotKey(date, slot)), routineMap, foodMap);
      slotValues.push({ messId: mess.id, date, slot, finalized: true, foodName: menu.name, units: menu.units });
      for (const member of memberRows) {
        if (!activeOn(member, date)) continue;
        const eat = markMap.get(`${member.id}|${slotKey(date, slot)}`) ?? patternAllows(member.pattern, slot, date);
        mealValues.push({ messId: mess.id, memberId: member.id, date, slot, eat });
      }
      done.add(slotKey(date, slot));
    }

    for (const part of chunks(slotValues)) {
      await db
        .insert(daySlots)
        .values(part)
        .onConflictDoUpdate({
          target: [daySlots.messId, daySlots.date, daySlots.slot],
          set: { finalized: true, foodName: sql`excluded.food_name`, units: sql`excluded.units` },
        });
    }
    for (const part of chunks(mealValues)) {
      await db.insert(meals).values(part).onConflictDoNothing();
    }
  }

  let finalizedDate = mess.finalizedDate;
  for (
    let next = addDays(finalizedDate, 1);
    next <= now.date && slots.every((s) => done.has(slotKey(next, s)));
    next = addDays(next, 1)
  ) {
    finalizedDate = next;
  }
  if (finalizedDate !== mess.finalizedDate) {
    await db.update(messes).set({ finalizedDate }).where(eq(messes.id, mess.id));
  }
  return { ...mess, finalizedDate };
}
