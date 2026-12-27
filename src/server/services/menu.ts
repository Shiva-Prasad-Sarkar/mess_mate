/** Food list with meal units, weekly routine and one-day menu changes. */
import { and, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { announcements, daySlots, foods, routine } from "@/db/schema";
import { cutoffStamp, formatUnits } from "@/lib/meals";
import { addDays, formatDay, weekdayOf } from "@/lib/time";
import { assertOpen, isAdmin, log, notify, requireActive, requireAdmin, type Ctx } from "../ctx";
import { loadMenuData, resolveMenu } from "../finalize";
import { clock, fail, newId, parse } from "../util";
import { canApprove, requireApprover } from "./duty";
import { zDate, zId, zNote, zSlot, zUnits } from "./schemas";

const foodSchema = z.object({
  id: zId.optional(),
  name: z.string().trim().min(1, "Name the food").max(40),
  units: zUnits,
});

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
  const id = newId();
  await ctx.db
    .insert(foods)
    .values({ id, messId: ctx.mess.id, name: data.name, units: data.units, createdAt: clock() });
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

async function usableFood(ctx: Ctx, foodId: string) {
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

const dayMenuSchema = z.object({ date: zDate, slot: zSlot, foodId: zId.nullable(), note: zNote });

/** A different menu for one day only. foodId = null goes back to the weekly routine. */
export async function setDayMenu(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(dayMenuSchema, input);
  await requireApprover(ctx, data.date);
  if (!isAdmin(ctx) && data.date < ctx.now.date) fail("Only an admin can change past days");
  if (data.date < ctx.mess.startDate) fail("That is before the mess started");
  const cfg = ctx.mess.slots[data.slot];
  if (data.foodId) await usableFood(ctx, data.foodId);

  const [row] = await ctx.db
    .select()
    .from(daySlots)
    .where(and(eq(daySlots.messId, ctx.mess.id), eq(daySlots.date, data.date), eq(daySlots.slot, data.slot)));
  const locked = !!row?.finalized || ctx.now.stamp >= cutoffStamp(data.date, cfg);
  if (locked && !isAdmin(ctx)) fail("This meal is locked. Ask an admin to change it.");

  const { foodMap, routineMap } = await loadMenuData(ctx.db, ctx.mess.id);
  const next = resolveMenu(
    ctx.mess,
    data.date,
    data.slot,
    { ...(row ?? ({} as never)), finalized: false, overrideFoodId: data.foodId },
    routineMap,
    foodMap,
  );
  const snapshot = row?.finalized ? { foodName: next.name, units: next.units } : {};
  if (row?.finalized) assertOpen(ctx, data.date);
  await ctx.db
    .insert(daySlots)
    .values({ messId: ctx.mess.id, date: data.date, slot: data.slot, overrideFoodId: data.foodId })
    .onConflictDoUpdate({
      target: [daySlots.messId, daySlots.date, daySlots.slot],
      set: { overrideFoodId: data.foodId, ...snapshot },
    });

  const fallback = data.foodId ? undefined : routineMap.get(`${weekdayOf(data.date)}|${data.slot}`);
  const name = next.name || (fallback ? foodMap.get(fallback)?.name : "") || "regular meal";
  const what = `${cfg.label}, ${formatDay(data.date)}`;
  const title = `Menu changed: ${what}`;
  const body = `${name} (${formatUnits(next.units)} meal)${data.note ? `. ${data.note}` : ""}`;
  await log(ctx, `${ctx.me.name} changed the menu of ${what} to ${name}`);
  if (data.date >= ctx.now.date) {
    await ctx.db.insert(announcements).values({
      id: newId(),
      messId: ctx.mess.id,
      authorId: ctx.me.id,
      type: "menu",
      date: data.date,
      title,
      body,
      createdAt: clock(),
    });
    await notify(ctx, "all", { title, body, url: `/home?d=${data.date}` });
  }
}
