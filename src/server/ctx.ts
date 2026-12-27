/** Every mess operation runs through `withMess`: one transaction, one writer per mess at a time. */
import { and, eq, sql } from "drizzle-orm";
import { getDb, type DB } from "@/db";
import { activity, members, messes, notifications, type Member, type Mess } from "@/db/schema";
import { rollPeriods } from "@/lib/periods";
import { formatDay, formatRange, localNow, type LocalNow } from "@/lib/time";
import { finalize } from "./finalize";
import { sendPushLater, type PushJob } from "./push";
import { clock, fail, newId } from "./util";

export type Ctx = {
  db: DB;
  userId: string;
  mess: Mess;
  me: Member;
  now: LocalNow;
  push: PushJob[];
};

/** Takes a per-mess lock for the rest of the transaction and brings meal records up to date. */
export async function lockMess(db: DB, messId: string, push: PushJob[]): Promise<{ mess: Mess; now: LocalNow }> {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${messId}))`);
  const [mess] = await db.select().from(messes).where(eq(messes.id, messId));
  if (!mess) fail("Mess not found");
  const now = localNow(mess.timezone, clock());
  return { mess: await rollOver(db, await finalize(db, mess, now), now, push), now };
}

/** Starts the next period once a final calculation date has passed, and tells everyone. */
export async function rollOver(db: DB, mess: Mess, now: LocalNow, push: PushJob[]): Promise<Mess> {
  if (mess.periodEnd && mess.periodEnd >= now.date) return mess;
  const { periodEnd, periodEnds, finished } = rollPeriods(mess, now.date);
  await db.update(messes).set({ periodEnd, periodEnds }).where(eq(messes.id, mess.id));

  // Only the latest period is announced, however long the app went unopened.
  const done = mess.periodEnd ? finished.at(-1) : undefined;
  if (done) {
    const everyone = await db.select().from(members).where(eq(members.messId, mess.id));
    const userIds = everyone.filter((m) => m.userId && !m.leftDate).map((m) => m.userId!);
    const message = {
      title: "Final calculation is ready",
      body: `${formatRange(done.start, done.end)}. Add anything still missing, then check the balances.`,
      url: `/money?p=${done.start}`,
    };
    if (userIds.length) {
      await db
        .insert(notifications)
        .values(userIds.map((userId) => ({ id: newId(), userId, messId: mess.id, createdAt: clock(), ...message })));
      push.push({ userIds, ...message });
    }
  }
  return { ...mess, periodEnd, periodEnds };
}

export async function transaction<T>(fn: (db: DB, push: PushJob[]) => Promise<T>): Promise<T> {
  const db = await getDb();
  const push: PushJob[] = [];
  const result = await db.transaction((tx) => fn(tx as unknown as DB, push));
  sendPushLater(push);
  return result;
}

export function withMess<T>(userId: string, messId: string, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
  return transaction(async (db, push) => {
    const { mess, now } = await lockMess(db, messId, push);
    const [me] = await db
      .select()
      .from(members)
      .where(and(eq(members.messId, messId), eq(members.userId, userId)));
    if (!me) fail("You are not a member of this mess");
    return fn({ db, userId, mess, me, now, push });
  });
}

/** Access ends the moment someone leaves; their meals up to that day still count. */
export const isActive = (ctx: Ctx) => !ctx.me.leftDate;
export const isAdmin = (ctx: Ctx) => ctx.me.role === "admin" && isActive(ctx);

export function requireActive(ctx: Ctx) {
  if (!isActive(ctx)) fail("You have left this mess, so you can only view it.");
}

export function requireAdmin(ctx: Ctx) {
  if (!isAdmin(ctx)) fail("Only a mess admin can do this");
}

export function assertOpen(ctx: Ctx, date: string) {
  const closed = ctx.mess.closedThrough;
  if (closed && date <= closed) {
    fail(`Accounts up to ${formatDay(closed)} are closed. An admin has to reopen them first.`);
  }
}

export function listMembers(ctx: Ctx): Promise<Member[]> {
  return ctx.db
    .select()
    .from(members)
    .where(eq(members.messId, ctx.mess.id))
    .orderBy(members.createdAt, members.id);
}

export async function getMember(ctx: Ctx, memberId: string): Promise<Member> {
  const [member] = await ctx.db
    .select()
    .from(members)
    .where(and(eq(members.id, memberId), eq(members.messId, ctx.mess.id)));
  if (!member) fail("Member not found");
  return member;
}

export type Message = { title: string; body?: string; url: string };

/** In-app + push notification. The person doing the action is never notified about it. */
export async function notify(ctx: Ctx, to: "all" | "admins" | (string | null | undefined)[], message: Message) {
  const everyone = await listMembers(ctx);
  const active = everyone.filter((m) => m.userId && !m.leftDate);
  const targets =
    to === "all" ? active : to === "admins" ? active.filter((m) => m.role === "admin") : active.filter((m) => to.includes(m.id));
  const userIds = [...new Set(targets.filter((m) => m.id !== ctx.me.id).map((m) => m.userId!))];
  if (userIds.length === 0) return;
  await ctx.db.insert(notifications).values(
    userIds.map((userId) => ({
      id: newId(),
      userId,
      messId: ctx.mess.id,
      title: message.title,
      body: message.body ?? null,
      url: message.url,
      createdAt: clock(),
    })),
  );
  ctx.push.push({ userIds, ...message });
}

export async function log(ctx: Ctx, summary: string) {
  await ctx.db
    .insert(activity)
    .values({ id: newId(), messId: ctx.mess.id, actorId: ctx.me.id, summary, createdAt: clock() });
}
