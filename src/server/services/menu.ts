/** Food list with meal units, weekly routine and one-day menu changes. */
import { and, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { announcements, daySlots, foods, menuRequests, routine, type DaySlot, type Food } from "@/db/schema";
import { cutoffStamp, formatUnits, type SlotKey } from "@/lib/meals";
import { addDays, formatDay, weekdayOf } from "@/lib/time";
import { assertOpen, isAdmin, log, notify, requireActive, requireAdmin, type Ctx } from "../ctx";
import { loadMenuData, resolveMenu } from "../finalize";
import { clock, fail, newId, parse } from "../util";
import { canApprove, canChangeMenu } from "./duty";
import { zDate, zId, zNote, zSlot, zUnits } from "./schemas";

export const zDish = z.object({ name: z.string().trim().min(1, "Name the food").max(40), units: zUnits });
const foodSchema = zDish.extend({ id: zId.optional() });

export async function addDish(ctx: Ctx, dish: { name: string; units: number }): Promise<string> {
  const id = newId();
  await ctx.db.insert(foods).values({ id, messId: ctx.mess.id, name: dish.name, units: dish.units, createdAt: clock() });
  return id;
}

export function assertNotListed(foodMap: Map<string, Food>, name: string) {
  const same = [...foodMap.values()].find((f) => !f.archived && f.name.toLowerCase() === name.toLowerCase());
  if (same) fail(`${same.name} is already on the food list. Pick it there.`);
}

export async function saveFood(ctx: Ctx, input: unknown): Promise<string> {
  requireActive(ctx);
  const data = parse(foodSchema, input);
  if (data.id) {
    requireAdmin(ctx);
    const [food] = await ctx.db.select().from(foods).where(and(eq(foods.id, data.id), eq(foods.messId, ctx.mess.id)));
    if (!food) fail("Food not found");
    await ctx.db.update(foods).set({ name: data.name, units: data.units }).where(eq(foods.id, food.id));
    await log(ctx, `${ctx.me.name} changed ${data.name} to ${formatUnits(data.units)} meal`);
    if (food.units !== data.units) {
      await notify(ctx, "all", { title: `${data.name} now counts as ${formatUnits(data.units)} meal`, url: "/menu" });
    }
    return food.id;
  }
  if (!(await canApprove(ctx, ctx.now.date)) && !(await canApprove(ctx, addDays(ctx.now.date, 1)))) {
    fail("Only an admin or the market person can add foods");
  }
  const id = await addDish(ctx, data);
  await log(ctx, `${ctx.me.name} added the food ${data.name} (${formatUnits(data.units)} meal)`);
  return id;
}

export async function archiveFood(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(z.object({ id: zId }), input);
  const [food] = await ctx.db
    .update(foods)
    .set({ archived: true })
    .where(and(eq(foods.id, data.id), eq(foods.messId, ctx.mess.id)))
    .returning();
  if (!food) fail("Food not found");
  await ctx.db.delete(routine).where(eq(routine.foodId, food.id));
  await ctx.db
    .update(menuRequests)
    .set({ status: "closed" })
    .where(and(eq(menuRequests.foodId, food.id), eq(menuRequests.status, "open")));
  await ctx.db
    .update(daySlots)
    .set({ overrideFoodId: null })
    .where(
      and(
        eq(daySlots.messId, ctx.mess.id),
        eq(daySlots.overrideFoodId, food.id),
        eq(daySlots.finalized, false),
        gte(daySlots.date, ctx.now.date),
      ),
    );
  await log(ctx, `${ctx.me.name} removed the food ${food.name}`);
}

export async function usableFood(ctx: Ctx, foodId: string) {
  const [food] = await ctx.db.select().from(foods).where(and(eq(foods.id, foodId), eq(foods.messId, ctx.mess.id)));
  if (!food || food.archived) fail("Food not found");
  return food;
}

const routineSchema = z.object({
  cells: z.array(z.object({ weekday: z.number().int().min(0).max(6), slot: zSlot, foodId: zId.nullable() })).max(21),
});

export async function saveRoutine(ctx: Ctx, input: unknown) {
  requireAdmin(ctx);
  const data = parse(routineSchema, input);
  const { routineMap } = await loadMenuData(ctx.db, ctx.mess.id);
  let changed = 0;
  for (const cell of data.cells) {
    if ((routineMap.get(`${cell.weekday}|${cell.slot}`) ?? null) === cell.foodId) continue;
    if (cell.foodId) await usableFood(ctx, cell.foodId);
    await ctx.db
      .delete(routine)
      .where(and(eq(routine.messId, ctx.mess.id), eq(routine.weekday, cell.weekday), eq(routine.slot, cell.slot)));
    if (cell.foodId) {
      await ctx.db
        .insert(routine)
        .values({ messId: ctx.mess.id, weekday: cell.weekday, slot: cell.slot, foodId: cell.foodId });
    }
    changed++;
  }
  if (!changed) return;
  await log(ctx, `${ctx.me.name} changed the weekly food routine`);
  await notify(ctx, "all", { title: "The weekly food routine changed", url: "/menu" });
}

export async function menuRow(ctx: Ctx, date: string, slot: SlotKey): Promise<DaySlot | undefined> {
  const [row] = await ctx.db
    .select()
    .from(daySlots)
    .where(and(eq(daySlots.messId, ctx.mess.id), eq(daySlots.date, date), eq(daySlots.slot, slot)));
  return row;
}

export const isLocked = (ctx: Ctx, date: string, slot: SlotKey, row: DaySlot | undefined) =>
  !!row?.finalized || ctx.now.stamp >= cutoffStamp(date, ctx.mess.slots[slot]);

/** Stores the new menu and tells everyone. Whether the person may do this is checked by the caller. */
export async function writeDayMenu(
  ctx: Ctx,
  change: { date: string; slot: SlotKey; foodId: string | null; note: string | null; how?: string },
) {
  const { date, slot, foodId, note, how } = change;
  const row = await menuRow(ctx, date, slot);
  const { foodMap, routineMap } = await loadMenuData(ctx.db, ctx.mess.id);
  const next = resolveMenu(
    ctx.mess,
    date,
    slot,
    { ...(row ?? ({} as never)), finalized: false, overrideFoodId: foodId },
    routineMap,
    foodMap,
  );
  const snapshot = row?.finalized ? { foodName: next.name, units: next.units } : {};
  if (row?.finalized) assertOpen(ctx, date);
  await ctx.db
    .insert(daySlots)
    .values({ messId: ctx.mess.id, date, slot, overrideFoodId: foodId })
    .onConflictDoUpdate({
      target: [daySlots.messId, daySlots.date, daySlots.slot],
      set: { overrideFoodId: foodId, ...snapshot },
    });

  const fallback = foodId ? undefined : routineMap.get(`${weekdayOf(date)}|${slot}`);
  const name = next.name || (fallback ? foodMap.get(fallback)?.name : "") || "regular meal";
  const what = `${ctx.mess.slots[slot].label}, ${formatDay(date)}`;
  const title = `Menu changed: ${what}`;
  const body = [`${name} (${formatUnits(next.units)} meal)`, note, how].filter(Boolean).join(". ");
  await log(ctx, how ? `Menu of ${what} changed to ${name} (${how})` : `${ctx.me.name} changed the menu of ${what} to ${name}`);
  if (date >= ctx.now.date) {
    await ctx.db.insert(announcements).values({
      id: newId(),
      messId: ctx.mess.id,
      authorId: ctx.me.id,
      type: "menu",
      date,
      title,
      body,
      createdAt: clock(),
    });
    await notify(ctx, "all", { title, body, url: `/home?d=${date}` });
  }
}

const dayMenuSchema = z.object({ date: zDate, slot: zSlot, foodId: zId.nullable(), newFood: zDish.nullish(), note: zNote });

/**
 * A different menu for one day only. foodId = null goes back to the weekly routine.
 * Only that day's market person may do this; anyone else asks and the mess votes (menuVotes.ts).
 */
export async function setDayMenu(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(dayMenuSchema, input);
  if (data.date < ctx.mess.startDate) fail("That is before the mess started");
  if (isLocked(ctx, data.date, data.slot, await menuRow(ctx, data.date, data.slot))) {
    // After the cutoff this only corrects the record of what was cooked.
    if (!isAdmin(ctx)) fail("This meal is locked. Ask an admin to change it.");
  } else if (!(await canChangeMenu(ctx, data.date))) {
    fail("Only that day's market person can change the menu. You can ask for a change instead.");
  }
  let foodId = data.foodId;
  if (data.newFood) {
    assertNotListed((await loadMenuData(ctx.db, ctx.mess.id)).foodMap, data.newFood.name);
    foodId = await addDish(ctx, data.newFood);
  } else if (foodId) {
    await usableFood(ctx, foodId);
  }
  await writeDayMenu(ctx, { ...data, foodId });
  // Whatever people were voting on for this meal has been overtaken.
  await ctx.db
    .update(menuRequests)
    .set({ status: "closed" })
    .where(
      and(
        eq(menuRequests.messId, ctx.mess.id),
        eq(menuRequests.date, data.date),
        eq(menuRequests.slot, data.slot),
        eq(menuRequests.status, "open"),
      ),
    );
}
