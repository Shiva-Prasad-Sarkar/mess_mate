/** Notifications, push subscriptions and the activity log. */
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { activity, notifications, pushSubscriptions } from "@/db/schema";
import type { Ctx } from "../ctx";
import { isPushEndpoint } from "../push";
import { clock, fail, parse } from "../util";

export async function listNotifications(userId: string) {
  const db = await getDb();
  return db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(60);
}

export async function unreadCount(userId: string): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return Number(row?.n ?? 0);
}

export async function markAllRead(userId: string) {
  const db = await getDb();
  await db
    .update(notifications)
    .set({ readAt: clock() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}

const subscriptionSchema = z.object({
  endpoint: z.string().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

export async function savePushSubscription(userId: string, input: unknown) {
  const data = parse(subscriptionSchema, input);
  if (!isPushEndpoint(data.endpoint)) fail("This browser's push service is not supported");
  const db = await getDb();
  const values = { userId, p256dh: data.keys.p256dh, auth: data.keys.auth };
  await db
    .insert(pushSubscriptions)
    .values({ endpoint: data.endpoint, ...values })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
}

export async function removePushSubscription(userId: string, endpoint: string) {
  const db = await getDb();
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export async function getActivity(ctx: Ctx) {
  return ctx.db
    .select()
    .from(activity)
    .where(eq(activity.messId, ctx.mess.id))
    .orderBy(desc(activity.createdAt))
    .limit(150);
}
