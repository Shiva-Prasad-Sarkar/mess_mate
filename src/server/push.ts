/** Web Push (free: delivered by the browser vendors). VAPID keys are generated once and kept in the database. */
import { eq, inArray } from "drizzle-orm";
import { after } from "next/server";
import webpush from "web-push";
import { getDb, type DB } from "@/db";
import { appConfig, pushSubscriptions } from "@/db/schema";

export type PushJob = { userIds: string[]; title: string; body?: string; url: string };

export async function getVapidKeys(db: DB): Promise<{ publicKey: string; privateKey: string }> {
  const read = () => db.select().from(appConfig).where(eq(appConfig.key, "vapid"));
  let [row] = await read();
  if (!row) {
    await db
      .insert(appConfig)
      .values({ key: "vapid", value: JSON.stringify(webpush.generateVAPIDKeys()) })
      .onConflictDoNothing();
    [row] = await read();
  }
  return JSON.parse(row.value);
}

/** Only real push services may receive requests from this server. */
export function isPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === "https:" &&
      /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(url.hostname)
    );
  } catch {
    return false;
  }
}

async function sendPush(jobs: PushJob[]) {
  const db = await getDb();
  const userIds = [...new Set(jobs.flatMap((j) => j.userIds))];
  const subs = await db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.userId, userIds));
  if (subs.length === 0) return;
  const keys = await getVapidKeys(db);
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const subject = process.env.VAPID_SUBJECT || (host ? `https://${host}` : "mailto:messmate@example.com");

  await Promise.all(
    jobs.flatMap((job) =>
      subs
        .filter((s) => job.userIds.includes(s.userId))
        .map(async (s) => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              JSON.stringify({ title: job.title, body: job.body ?? "", url: job.url }),
              { vapidDetails: { subject, ...keys }, TTL: 12 * 60 * 60, urgency: "high", timeout: 8000 },
            );
          } catch (error) {
            const status = (error as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) {
              await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, s.endpoint));
            } else {
              console.error("Push failed", status ?? error);
            }
          }
        }),
    ),
  );
}

/** Sends after the response has gone out, so the user never waits for push delivery. */
export function sendPushLater(jobs: PushJob[]) {
  if (jobs.length === 0) return;
  const run = () => sendPush(jobs).catch((error) => console.error("Push failed", error));
  try {
    after(run);
  } catch {
    void run(); // outside a request (tests, scripts)
  }
}
