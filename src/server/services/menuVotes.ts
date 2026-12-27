/**
 * Menu requests. A member who does not have market duty that day asks for a different menu.
 * It changes when more than half of the mess agrees, or when the person who may change the
 * menu accepts it. Voting ends when the meal is locked.
 */
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import { menuRequests, menuVotes, type Member } from "@/db/schema";
import { cutoffStamp, type SlotKey } from "@/lib/meals";
import { addDays, formatDay, formatTime } from "@/lib/time";
import { listMembers, log, notify, requireActive, type Ctx } from "../ctx";
import { activeOn, loadMenuData, resolveMenu } from "../finalize";
import { clock, fail, newId, parse } from "../util";
import { canChangeMenu, loadDuty } from "./duty";
import { addDish, assertNotListed, isLocked, menuRow, usableFood, writeDayMenu, zDish } from "./menu";
import { zDate, zId, zNote, zSlot } from "./schemas";

type MenuRequest = typeof menuRequests.$inferSelect;

/** Everyone in the mess on that day has a say, whether or not they have installed the app yet. */
export const votersOn = (members: Member[], date: string) => members.filter((m) => !m.leftDate && activeOn(m, date));

/** "Most of the people": more than half. */
export const majority = (voters: number) => Math.floor(voters / 2) + 1;

/** Whose "agree" settles a request at once: the market person, or an admin if nobody has market. */
function deciders(members: Member[], duty: string | null): Set<string> {
  return new Set(duty ? [duty] : members.filter((m) => m.role === "admin").map((m) => m.id));
}

async function assertVoting(ctx: Ctx, date: string, slot: SlotKey) {
  const row = await menuRow(ctx, date, slot);
  if (isLocked(ctx, date, slot, row)) fail("This meal is already locked, so its menu is settled");
  if (row?.cancelled) fail("This meal is cancelled");
  return row;
}

/** What is being asked for, in words. */
function wanted(request: MenuRequest, foodMap: Map<string, { name: string; units: number }>, ctx: Ctx) {
  const food = request.foodId ? foodMap.get(request.foodId) : undefined;
  if (food) return { name: food.name, units: food.units };
  if (request.newName) return { name: request.newName, units: request.newUnits ?? ctx.mess.slots[request.slot].units };
  return { name: "The usual weekly menu", units: null };
}

const what = (ctx: Ctx, r: { date: string; slot: SlotKey }) => `${ctx.mess.slots[r.slot].label}, ${formatDay(r.date)}`;

async function close(ctx: Ctx, id: string, status: MenuRequest["status"], foodId?: string) {
  await ctx.db.update(menuRequests).set({ status, foodId }).where(eq(menuRequests.id, id));
}

/**
 * Changes the menu once enough people agree, or drops the request once they no longer can.
 * `iAgreed`: the signed-in member has just tapped "agree".
 */
async function settle(ctx: Ctx, request: MenuRequest, iAgreed = false): Promise<"open" | "passed" | "rejected"> {
  const members = await listMembers(ctx);
  const voters = votersOn(members, request.date);
  const votes = (await ctx.db.select().from(menuVotes).where(eq(menuVotes.requestId, request.id))).filter((v) =>
    voters.some((m) => m.id === v.memberId),
  );
  const agreed = votes.filter((v) => v.agree);
  const accepted = iAgreed && deciders(members, (await loadDuty(ctx)).on(request.date)).has(ctx.me.id);

  if (accepted || agreed.length >= majority(voters.length)) {
    const foodId = request.newName
      ? await addDish(ctx, { name: request.newName, units: request.newUnits! })
      : request.foodId;
    const how = accepted
      ? `${ctx.me.name} accepted the request`
      : `${agreed.length} of ${voters.length} members agreed`;
    await writeDayMenu(ctx, { date: request.date, slot: request.slot, foodId, note: request.note, how });
    await close(ctx, request.id, "passed", foodId ?? undefined);
    return "passed";
  }

  if (votes.length - agreed.length > voters.length - majority(voters.length)) {
    await close(ctx, request.id, "rejected");
    await log(ctx, `The menu request for ${what(ctx, request)} did not get enough support`);
    await notify(ctx, [request.memberId], {
      title: "Your menu request did not pass",
      body: what(ctx, request),
      url: "/requests",
    });
    return "rejected";
  }
  return "open";
}

const askSchema = z.object({
  date: zDate,
  slot: zSlot,
  foodId: zId.nullable(),
  newFood: zDish.nullish(),
  note: zNote,
});

/** Asks for a different menu. The person asking counts as the first "agree". */
export async function requestMenu(ctx: Ctx, input: unknown): Promise<"open" | "passed" | "rejected"> {
  requireActive(ctx);
  const data = parse(askSchema, input);
  if (data.date < ctx.mess.startDate) fail("That is before the mess started");
  if (data.date > addDays(ctx.now.date, 60)) fail("Pick a day within the next two months");
  if (!ctx.mess.slots[data.slot].enabled) fail("That meal is not counted in this mess");
  const row = await assertVoting(ctx, data.date, data.slot);
  if (await canChangeMenu(ctx, data.date)) fail("You look after the menu that day, so just change it");
  if (!votersOn(await listMembers(ctx), data.date).some((m) => m.id === ctx.me.id)) {
    fail("You are not in the mess on that day");
  }
  const [open] = await ctx.db
    .select({ id: menuRequests.id })
    .from(menuRequests)
    .where(
      and(
        eq(menuRequests.messId, ctx.mess.id),
        eq(menuRequests.date, data.date),
        eq(menuRequests.slot, data.slot),
        eq(menuRequests.status, "open"),
      ),
    );
  if (open) fail("There is already a request for this meal. Vote on that one.");

  const { foodMap, routineMap } = await loadMenuData(ctx.db, ctx.mess.id);
  const current = resolveMenu(ctx.mess, data.date, data.slot, row, routineMap, foodMap);
  const fresh = data.newFood ?? null;
  const foodId = fresh ? null : data.foodId;
  if (fresh) {
    assertNotListed(foodMap, fresh.name);
  } else if (foodId) {
    await usableFood(ctx, foodId);
    if (foodId === current.foodId) fail("That is already the menu");
  } else if (!row?.overrideFoodId) {
    fail("That is already the menu");
  }

  const request: MenuRequest = {
    id: newId(),
    messId: ctx.mess.id,
    memberId: ctx.me.id,
    date: data.date,
    slot: data.slot,
    foodId,
    newName: fresh?.name ?? null,
    newUnits: fresh?.units ?? null,
    note: data.note,
    status: "open",
    createdAt: clock(),
  };
  await ctx.db.insert(menuRequests).values(request);
  await ctx.db.insert(menuVotes).values({ requestId: request.id, memberId: ctx.me.id, agree: true });
  const food = wanted(request, foodMap, ctx);
  await log(ctx, `${ctx.me.name} asked for ${food.name} (${what(ctx, data)})`);

  const result = await settle(ctx, request);
  if (result === "open") {
    const [day, time] = cutoffStamp(data.date, ctx.mess.slots[data.slot]).split(" ");
    await notify(ctx, "all", {
      title: `Menu request: ${what(ctx, data)}`,
      body: `${ctx.me.name} asks for ${food.name}. Agree or not before ${formatTime(time)}, ${formatDay(day)}.`,
      url: "/home",
    });
  }
  return result;
}

async function openRequest(ctx: Ctx, id: string): Promise<MenuRequest> {
  const [request] = await ctx.db
    .select()
    .from(menuRequests)
    .where(and(eq(menuRequests.id, id), eq(menuRequests.messId, ctx.mess.id)));
  if (!request || request.status !== "open") fail("This vote is already over");
  return request;
}

export async function voteMenu(ctx: Ctx, input: unknown): Promise<"open" | "passed" | "rejected"> {
  requireActive(ctx);
  const data = parse(z.object({ id: zId, agree: z.boolean() }), input);
  const request = await openRequest(ctx, data.id);
  await assertVoting(ctx, request.date, request.slot);
  if (request.memberId === ctx.me.id) fail("You asked for this. Withdraw it if you changed your mind.");
  if (!votersOn(await listMembers(ctx), request.date).some((m) => m.id === ctx.me.id)) {
    fail("You are not in the mess on that day");
  }
  await ctx.db
    .insert(menuVotes)
    .values({ requestId: request.id, memberId: ctx.me.id, agree: data.agree })
    .onConflictDoUpdate({ target: [menuVotes.requestId, menuVotes.memberId], set: { agree: data.agree } });
  return settle(ctx, request, data.agree);
}

export async function withdrawMenu(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(z.object({ id: zId }), input);
  const request = await openRequest(ctx, data.id);
  if (request.memberId !== ctx.me.id) fail("Only the person who asked can withdraw it");
  await close(ctx, request.id, "withdrawn");
}

export type MenuRequestState = MenuRequest["status"] | "expired";

export type MenuRequestInfo = {
  id: string;
  createdAt: Date;
  date: string;
  slot: SlotKey;
  state: MenuRequestState;
  by: string;
  mine: boolean;
  food: string;
  units: number | null;
  /** What is on the menu at the moment. */
  current: string;
  note: string | null;
  yes: number;
  no: number;
  needed: number;
  voters: number;
  myVote: boolean | null;
  canVote: boolean;
  /** My "agree" changes the menu straight away. */
  decides: boolean;
  /** Voting ends at this "date time". */
  closes: string;
};

/** Requests for today and later that can still be voted on, or (with `since`) all of them since a day. */
export async function listMenuRequests(ctx: Ctx, since?: string): Promise<MenuRequestInfo[]> {
  const rows = await ctx.db
    .select()
    .from(menuRequests)
    .where(
      and(
        eq(menuRequests.messId, ctx.mess.id),
        gte(menuRequests.date, since ?? ctx.now.date),
        ...(since ? [] : [eq(menuRequests.status, "open")]),
      ),
    )
    .orderBy(desc(menuRequests.createdAt))
    .limit(40);
  if (!rows.length) return [];

  const votes = await ctx.db
    .select()
    .from(menuVotes)
    .where(inArray(menuVotes.requestId, rows.map((r) => r.id)));
  const members = await listMembers(ctx);
  const duty = await loadDuty(ctx);
  const { foodMap, routineMap } = await loadMenuData(ctx.db, ctx.mess.id);

  const list: MenuRequestInfo[] = [];
  for (const request of rows) {
    const day = await menuRow(ctx, request.date, request.slot);
    const over = isLocked(ctx, request.date, request.slot, day) || !!day?.cancelled;
    const state = request.status === "open" && over ? "expired" : request.status;
    if (!since && state !== "open") continue;

    const voters = votersOn(members, request.date);
    const counted = votes.filter((v) => v.requestId === request.id && voters.some((m) => m.id === v.memberId));
    const mine = request.memberId === ctx.me.id;
    const eligible = voters.some((m) => m.id === ctx.me.id);
    const food = wanted(request, foodMap, ctx);
    list.push({
      id: request.id,
      createdAt: request.createdAt,
      date: request.date,
      slot: request.slot,
      state,
      by: members.find((m) => m.id === request.memberId)?.name ?? "?",
      mine,
      food: food.name,
      units: food.units,
      current: resolveMenu(ctx.mess, request.date, request.slot, day, routineMap, foodMap).name || "not set",
      note: request.note,
      yes: counted.filter((v) => v.agree).length,
      no: counted.filter((v) => !v.agree).length,
      needed: majority(voters.length),
      voters: voters.length,
      myVote: counted.find((v) => v.memberId === ctx.me.id)?.agree ?? null,
      canVote: state === "open" && eligible && !mine,
      decides: eligible && deciders(members, duty.on(request.date)).has(ctx.me.id),
      closes: cutoffStamp(request.date, ctx.mess.slots[request.slot]),
    });
  }
  return since ? list : list.sort((a, b) => a.closes.localeCompare(b.closes));
}
