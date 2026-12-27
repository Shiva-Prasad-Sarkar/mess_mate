/** Morning notice to whoever has market duty: how many plates to shop for. Run once a day by /api/cron. */
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { members, messes, notifications } from "@/db/schema";
import { lockMess, transaction, type Ctx } from "./ctx";
import { getDays } from "./services/meals";
import { clock, newId } from "./util";

async function remind(messId: string): Promise<boolean> {
  return transaction(async (db, push) => {
    const { mess, now } = await lockMess(db, messId, push);
    if (mess.remindedDate && mess.remindedDate >= now.date) return false;
    await db.update(messes).set({ remindedDate: now.date }).where(eq(messes.id, mess.id));

    // Reading only needs the mess, the database and the time; there is no signed-in member here.
    const ctx = { db, mess, now, push } as unknown as Ctx;
    const [day] = await getDays(ctx, now.date, now.date);
    if (!day.dutyId) return false;
    const [duty] = await db.select().from(members).where(eq(members.id, day.dutyId));
    const cooking = day.slots.filter((s) => !s.cancelled && s.eating + s.guestCount > 0);
    if (!duty?.userId || cooking.length === 0) return false;

    const message = {
      title: "Your market day",
      body: cooking.map((s) => `${s.label}: ${s.eating + s.guestCount} plates`).join(" · "),
      url: "/home",
    };
    await db
      .insert(notifications)
      .values({ id: newId(), userId: duty.userId, messId: mess.id, createdAt: clock(), ...message });
    push.push({ userIds: [duty.userId], ...message });
    return true;
  });
}

export async function sendMarketReminders(): Promise<number> {
  const db = await getDb();
  let sent = 0;
  for (const { id } of await db.select({ id: messes.id }).from(messes)) {
    try {
      if (await remind(id)) sent++;
    } catch (error) {
      console.error("Reminder failed for mess", id, error);
    }
  }
  return sent;
}
