/** A whole month in the life of a mess, run against a real (embedded) Postgres with a controllable clock. */
import { createECDH, randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import webpush from "web-push";
import { createLocalDb, getDb, setDb } from "@/db";
import { ALL_WEEK, DEFAULT_SLOTS } from "@/lib/meals";
import { authenticate, createUser, resetPassword } from "@/server/auth";
import { withMess, type Ctx } from "@/server/ctx";
import { sendMarketReminders } from "@/server/reminders";
import { setClock } from "@/server/util";
import { saveWeeklyDuty, setDateDuty } from "@/server/services/duty";
import { listNotifications, savePushSubscription, unreadCount } from "@/server/services/feed";
import * as meals from "@/server/services/meals";
import * as menu from "@/server/services/menu";
import * as votes from "@/server/services/menuVotes";
import * as mess from "@/server/services/mess";
import * as money from "@/server/services/money";

/** Time in Dhaka. */
const at = (stamp: string) => setClock(new Date(`${stamp.replace(" ", "T")}:00+06:00`));

const all = { breakfast: ALL_WEEK, lunch: ALL_WEEK, dinner: ALL_WEEK };
const noBreakfast = { ...all, breakfast: 0 };

let messId = "";
let rahim = "";
let karim = "";
let nayeem = "";
const id: Record<string, string> = {};

const as = <T>(userId: string, fn: (ctx: Ctx) => Promise<T>) => withMess(userId, messId, fn);
const day = async (date: string) => (await as(rahim, (c) => meals.getDays(c, date, date)))[0];
const slot = async (date: string, key: string) => (await day(date)).slots.find((s) => s.slot === key)!;
const report = (period?: string) => as(rahim, (c) => money.getReport(c, { period }));
const rowOf = async (name: string, period?: string) => (await report(period)).rows.find((r) => r.name === name)!;

beforeAll(async () => {
  // TEST_DATABASE_URL runs the same month against a real Postgres server, through the production driver.
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  else setDb(await createLocalDb("memory://"));
  at("2026-12-01 06:00");
  const db = await getDb();
  rahim = (await createUser(db, { name: "Rahim", login: "01700000001", password: "secret1" })).id;
  karim = (await createUser(db, { name: "Karim", login: "karim@example.com", password: "secret2" })).id;
  nayeem = (await createUser(db, { name: "Nayeem", login: "01700000003", password: "secret3" })).id;
  messId = await mess.createMess(rahim, {
    name: "Green House",
    myName: "Rahim",
    myPattern: all,
    currency: "৳",
    timezone: "Asia/Dhaka",
    startDate: "2026-12-01",
    skipPassedToday: true,
    finalDate: null,
    slots: DEFAULT_SLOTS,
    members: [
      { name: "Karim", pattern: all },
      { name: "Sumon", pattern: all },
      { name: "Tanvir", pattern: noBreakfast },
    ],
    foods: [
      { key: "egg", name: "Rice + Egg", units: 50 },
      { key: "chicken", name: "Rice + Chicken", units: 100 },
    ],
    routine: [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [
      { weekday, slot: "breakfast" as const, foodKey: "egg" },
      { weekday, slot: "lunch" as const, foodKey: "chicken" },
      { weekday, slot: "dinner" as const, foodKey: "egg" },
    ]),
    duty: [
      { weekday: 2, member: 1 }, // Tuesday: Karim
      { weekday: 3, member: 2 },
    ],
  });
});

describe("a month in the mess", () => {
  it("lets someone join by claiming their name", async () => {
    const [first] = await as(rahim, async (c) => [c.mess.inviteCode]);
    const info = await mess.getInvite(first.toLowerCase());
    expect(info?.unclaimed.map((m) => m.name)).toEqual(["Karim", "Sumon", "Tanvir"]);
    await mess.joinMess(karim, { code: first, claimId: info!.unclaimed[0].id });
    const days = await day("2026-12-01");
    for (const m of await as(rahim, async (c) => (await import("@/server/ctx")).listMembers(c))) id[m.name] = m.id;
    expect(days.dutyId).toBe(id.Karim);
    expect(days.slots.map((s) => s.foodName)).toEqual(["Rice + Egg", "Rice + Chicken", "Rice + Egg"]);
    expect(await unreadCount(rahim)).toBe(1);
  });

  it("blocks changes after the cutoff and allows a request instead", async () => {
    expect(await as(karim, (c) => meals.setMeals(c, { dates: ["2026-12-01"], slots: ["breakfast"], eat: false }))).toEqual({
      changed: 1,
      locked: 0,
    });
    at("2026-12-01 09:00");
    expect(await as(karim, (c) => meals.setMeals(c, { dates: ["2026-12-01"], slots: ["breakfast"], eat: true }))).toEqual({
      changed: 0,
      locked: 1,
    });
    await as(karim, (c) => meals.requestChange(c, { date: "2026-12-01", slot: "breakfast", wantEat: true, reason: "Woke late" }));
    await expect(
      as(karim, (c) => meals.requestChange(c, { date: "2026-12-01", slot: "breakfast", wantEat: true })),
    ).rejects.toThrow("already sent");
    expect((await slot("2026-12-01", "breakfast")).eating).toBe(2);

    // Karim has market duty on Tuesday, but nobody except an admin may decide their own request.
    const pending = await as(rahim, meals.getPending);
    expect((await as(karim, meals.getPending)).requests).toHaveLength(0);
    await expect(
      as(karim, (c) => meals.decideRequest(c, { id: pending.requests[0].id, approve: true })),
    ).rejects.toThrow("your own");
    await as(rahim, (c) => meals.decideRequest(c, { id: pending.requests[0].id, approve: true }));
    expect((await slot("2026-12-01", "breakfast")).eating).toBe(3);
  });

  it("counts guest meals, asking first when the cutoff has passed", async () => {
    at("2026-12-01 16:00");
    expect(await as(karim, (c) => meals.addGuest(c, { date: "2026-12-01", slot: "dinner", count: 2 }))).toEqual({
      status: "approved",
    });
    at("2026-12-01 18:00");
    expect(await as(karim, (c) => meals.addGuest(c, { date: "2026-12-01", slot: "lunch", count: 1 }))).toEqual({
      status: "pending",
    });
    const pending = await as(rahim, meals.getPending);
    await as(rahim, (c) => meals.decideGuest(c, { id: pending.guests[0].id, approve: false, note: "No food left" }));
    const dinner = await slot("2026-12-01", "dinner");
    expect([dinner.eating, dinner.guestCount]).toEqual([4, 2]);
    expect((await rowOf("Karim")).units).toBe(300);
  });

  it("stops counting a cancelled meal and an accepted complaint", async () => {
    at("2026-12-02 07:00");
    await expect(
      as(karim, (c) => meals.announceMaid(c, { date: "2026-12-02", slots: ["dinner"], cancelMeals: true })),
    ).rejects.toThrow("market person");
    await as(karim, (c) => meals.announceMaid(c, { date: "2026-12-02", slots: ["dinner"], cancelMeals: false }));
    await as(rahim, (c) => meals.announceMaid(c, { date: "2026-12-02", slots: ["dinner"], cancelMeals: true }));
    at("2026-12-02 12:00");
    await as(karim, (c) => meals.fileComplaint(c, { date: "2026-12-02", slot: "lunch", message: "No food for me" }));
    await expect(as(karim, (c) => meals.decideComplaint(c, { id: "x", accept: true }))).rejects.toThrow("admin");
    const pending = await as(rahim, meals.getPending);
    await as(rahim, (c) => meals.decideComplaint(c, { id: pending.complaints[0].id, accept: true }));
    expect((await slot("2026-12-02", "lunch")).eating).toBe(3);
    expect((await slot("2026-12-02", "dinner")).cancelled).toBe(true);
    expect((await rowOf("Karim")).units).toBe(350);
    expect((await listNotifications(karim)).some((n) => n.title.startsWith("Complaint accepted"))).toBe(true);
  });

  it("switches many days at once and locks them in even if nobody opens the app", async () => {
    const dates = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 3).padStart(2, "0")}`);
    const result = await as(rahim, (c) =>
      meals.setMeals(c, { memberId: id.Sumon, dates, slots: ["breakfast", "lunch", "dinner"], eat: false }),
    );
    expect(result).toEqual({ changed: 30, locked: 0 });
    at("2026-12-05 20:00");
    const rows = (await report()).rows;
    expect(Object.fromEntries(rows.map((r) => [r.name, r.units]))).toEqual({
      Rahim: 950,
      Karim: 950,
      Sumon: 350,
      Tanvir: 700,
    });
  });

  it("settles the money to the last paisa", async () => {
    await as(rahim, (c) =>
      money.addExpense(c, { date: "2026-12-05", amount: "1000", category: "meal", description: "Rice and chicken" }),
    );
    await as(karim, (c) =>
      money.addExpense(c, { date: "2026-12-05", amount: "500.50", category: "meal", description: "Eggs" }),
    );
    await as(rahim, (c) =>
      money.addExpense(c, { date: "2026-12-05", amount: "400", category: "common", description: "Washing soap" }),
    );
    await expect(
      as(karim, (c) =>
        money.addExpense(c, { date: "2026-12-05", amount: "10", category: "meal", description: "x", payerId: id.Rahim }),
      ),
    ).rejects.toThrow("admin");

    const r = await report();
    expect([r.mealTotal, r.commonTotal, r.totalUnits]).toEqual([150050, 40000, 2950]);
    expect(Object.fromEntries(r.rows.map((x) => [x.name, x.closing]))).toEqual({
      Rahim: 81679,
      Karim: -8271,
      Sumon: -27803,
      Tanvir: -45605,
    });
    expect(r.transfers).toHaveLength(3);

    await expect(
      as(karim, (c) =>
        money.addPayment(c, { fromId: id.Karim, toId: id.Rahim, amount: "82.71", date: "2026-12-05" }),
      ),
    ).rejects.toThrow("receiver");
    await as(rahim, (c) => money.addPayment(c, { fromId: id.Tanvir, toId: id.Rahim, amount: "456.05", date: "2026-12-05" }));
    expect((await rowOf("Tanvir")).closing).toBe(0);
    expect((await rowOf("Rahim")).closing).toBe(36074);
  });

  it("never rewrites history when menus or defaults change later", async () => {
    const before = (await report()).rows.map((r) => r.units);
    const egg = (await day("2026-12-06")).slots[0].foodId!;
    await as(rahim, (c) => menu.saveFood(c, { id: egg, name: "Rice + Egg", units: 100 }));
    await as(rahim, (c) => mess.updateMember(c, { memberId: id.Tanvir, name: "Tanvir", pattern: all }));
    expect((await report()).rows.map((r) => r.units)).toEqual(before);
    expect((await slot("2026-12-06", "breakfast")).units).toBe(100);
    await as(rahim, (c) => menu.saveFood(c, { id: egg, name: "Rice + Egg", units: 50 }));
    await as(rahim, (c) => mess.updateMember(c, { memberId: id.Tanvir, name: "Tanvir", pattern: noBreakfast }));
  });

  it("changes one day's menu and swaps market duty", async () => {
    const chicken = (await day("2026-12-13")).slots[1].foodId!;
    await as(rahim, (c) => menu.setDayMenu(c, { date: "2026-12-07", slot: "dinner", foodId: chicken }));
    expect((await slot("2026-12-07", "dinner")).units).toBe(100);
    expect((await slot("2026-12-14", "dinner")).units).toBe(50);
    await as(rahim, (c) => setDateDuty(c, { date: "2026-12-08", memberId: id.Rahim }));
    expect((await day("2026-12-08")).dutyId).toBe(id.Rahim);
    expect((await day("2026-12-15")).dutyId).toBe(id.Karim);
  });

  it("handles someone joining and someone leaving mid-month", async () => {
    const code = await as(rahim, async (c) => c.mess.inviteCode);
    await mess.joinMess(nayeem, { code, name: "Nayeem", pattern: all });
    let n = await rowOf("Nayeem");
    expect([n.units, n.commonShare, n.closing]).toEqual([0, 0, 0]);
    await as(rahim, (c) => mess.removeMember(c, { memberId: id.Sumon }));
    at("2026-12-06 21:00");
    n = await rowOf("Nayeem");
    expect(n.units).toBe(200);
    expect((await rowOf("Sumon")).units).toBe(350);
    const r = await report();
    expect(r.rows.reduce((a, x) => a + x.closing, 0)).toBe(0);
  });

  it("carries balances into the next month and can close a month", async () => {
    at("2027-01-02 09:00");
    const december = await report("2026-12-01");
    const january = await report("2027-01-01");
    for (const row of january.rows) {
      expect(row.opening).toBe(december.rows.find((r) => r.memberId === row.memberId)?.closing ?? 0);
    }
    await as(rahim, (c) => mess.setPeriodClosed(c, { end: "2026-12-31", closed: true }));
    await expect(
      as(rahim, (c) => money.addExpense(c, { date: "2026-12-20", amount: "5", category: "meal", description: "late" })),
    ).rejects.toThrow("closed");
    await as(rahim, (c) => mess.setPeriodClosed(c, { end: "2026-12-31", closed: false }));
    await as(rahim, (c) => money.addExpense(c, { date: "2026-12-20", amount: "5", category: "meal", description: "late" }));
  });

  it("tells the market person how many plates to cook, once a day", async () => {
    at("2027-01-05 07:00"); // a Tuesday: Karim's market day
    expect(await sendMarketReminders()).toBe(1);
    expect(await sendMarketReminders()).toBe(0);
    const [latest] = await listNotifications(karim);
    expect(latest.title).toBe("Your market day");
    expect(latest.body).toContain("Lunch:");
  });

  it("switches off the rest of the day for someone removed, and keeps them out", async () => {
    at("2027-01-06 09:00"); // breakfast is locked, lunch and dinner are not
    const code = await as(rahim, async (c) => c.mess.inviteCode);
    const nayeemId = (await day("2027-01-06")).slots[0].entries.at(-1)!.memberId;
    const received = { fromId: id.Karim, toId: nayeemId, amount: "10", date: "2027-01-06" };
    await as(nayeem, (c) => money.addPayment(c, received));
    const paymentId = (await report()).payments.find((p) => p.toId === nayeemId)!.id;
    await as(rahim, (c) => mess.removeMember(c, { memberId: nayeemId }));
    at("2027-01-07 09:00");
    const [yesterday] = await as(rahim, (c) => meals.getDays(c, "2027-01-06", "2027-01-06"));
    expect(yesterday.slots.map((s) => s.entries.find((e) => e.memberId === nayeemId)?.eat)).toEqual([true, false, false]);
    await expect(mess.joinMess(nayeem, { code, name: "Nayeem again", pattern: all })).rejects.toThrow("no longer");
    // Nor can they move money around, not even records they made themselves.
    await expect(as(nayeem, (c) => money.addPayment(c, received))).rejects.toThrow("You have left");
    await expect(as(nayeem, (c) => money.deletePayment(c, { id: paymentId }))).rejects.toThrow("You have left");
  });

  it("copes with everyone tapping at the same moment", async () => {
    at("2027-01-09 12:00"); // two days of meals are still waiting to be locked in
    const dates = Array.from({ length: 8 }, (_, i) => `2027-01-${10 + i}`);
    const changes = await Promise.all([
      ...dates.map((date) => as(rahim, (c) => meals.setMeals(c, { dates: [date], slots: ["lunch"], eat: false }))),
      ...dates.map((date) => as(karim, (c) => meals.setMeals(c, { dates: [date], slots: ["dinner"], eat: false }))),
      ...dates.map(() => report().then(() => ({ changed: 1, locked: 0 }))),
    ]);
    expect(changes.every((r) => r.changed === 1)).toBe(true);
    const days = await as(rahim, (c) => meals.getDays(c, "2027-01-10", "2027-01-17"));
    for (const d of days) {
      const eaters = d.slots.map((x) => x.entries.filter((e) => e.eat).map((e) => e.memberId).sort());
      expect(eaters).toEqual([
        [id.Rahim, id.Karim].sort(), // Tanvir never takes breakfast
        [id.Karim, id.Tanvir].sort(), // Rahim switched lunch off
        [id.Rahim, id.Tanvir].sort(), // Karim switched dinner off
      ]);
    }
  });

  it("sends phone notifications and forgets devices that are gone", async () => {
    const device = createECDH("prime256v1");
    const keys = { p256dh: device.generateKeys("base64url"), auth: randomBytes(16).toString("base64url") };
    await savePushSubscription(karim, { endpoint: "https://fcm.googleapis.com/fcm/send/test-device", keys });
    const send = vi.spyOn(webpush, "sendNotification").mockImplementation(async (subscription, payload, options) => {
      // Builds the real signed and encrypted request (throws on a bad key or option) without sending it.
      webpush.generateRequestDetails(subscription, payload as string, options);
      throw Object.assign(new Error("gone"), { statusCode: 410 });
    });
    await as(rahim, (c) => meals.announce(c, { title: "Gas is finished" }));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(send.mock.calls[0][1])).title).toBe("Gas is finished");
    expect(send.mock.results[0].type).toBe("return");
    // The device answered "gone", so the next notice is not sent to it.
    await new Promise((resolve) => setTimeout(resolve, 200));
    await as(rahim, (c) => meals.announce(c, { title: "Gas is back" }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(send).toHaveBeenCalledTimes(1);
    await expect(send.mock.results[0].value).rejects.toThrow("gone");
    send.mockRestore();
  });

  it("protects accounts", async () => {
    const stranger = (await createUser(await getDb(), { name: "X", login: "x@example.com", password: "secret4" })).id;
    await expect(as(stranger, async () => 1)).rejects.toThrow("not a member");
    await expect(as(karim, (c) => mess.addMember(c, { name: "Z", pattern: all }))).rejects.toThrow("admin");

    const token = await as(rahim, (c) => mess.createResetToken(c, { memberId: id.Karim }));
    const db = await getDb();
    await resetPassword(db, token, "brand-new");
    await expect(resetPassword(db, token, "again-new")).rejects.toThrow("expired");
    expect((await authenticate(db, "karim@example.com", "brand-new")).id).toBe(karim);
    for (let i = 0; i < 8; i++) await expect(authenticate(db, "karim@example.com", "nope")).rejects.toThrow("Wrong");
    await expect(authenticate(db, "karim@example.com", "brand-new")).rejects.toThrow("Too many");
  });
});

const baseMess = {
  currency: "৳",
  timezone: "Asia/Dhaka",
  myPattern: all,
  skipPassedToday: true,
  finalDate: null as string | null,
  slots: DEFAULT_SLOTS, // without a menu a full day is 0.5 + 1 + 1 = 2.5 meals
  foods: [],
  routine: [],
  duty: [],
};

async function newUser(login: string) {
  return (await createUser(await getDb(), { name: "User", login, password: "secret9" })).id;
}

/** A mess of its own, with helpers bound to it. */
async function openMess(owner: string, input: Partial<mess.CreateMessInput> & Pick<mess.CreateMessInput, "startDate">) {
  const id = await mess.createMess(owner, {
    ...baseMess,
    name: "Lake View",
    myName: "Asha",
    members: [{ name: "Bela", pattern: all }],
    ...input,
  });
  const run = <T>(userId: string, fn: (ctx: Ctx) => Promise<T>) => withMess(userId, id, fn);
  const view = (request: money.ReportRequest = {}) => run(owner, (c) => money.getReport(c, request));
  const closing = async (request: money.ReportRequest = {}) =>
    Object.fromEntries((await view(request)).rows.map((r) => [r.name, r.closing]));
  const state = () => run(owner, async (c) => c.mess);
  return { run, view, closing, state };
}

describe("chosen start and final calculation dates", () => {
  let asha = "";
  let bela = "";
  let lake: Awaited<ReturnType<typeof openMess>>;

  beforeAll(async () => {
    at("2027-02-01 10:00");
    asha = await newUser("01800000001");
    bela = await newUser("01800000002");
    lake = await openMess(asha, { startDate: "2027-02-05", finalDate: "2027-02-20" });
  });

  it("counts nothing before the start date, but keeps what was bought early", async () => {
    const r = await lake.view();
    expect(r.period).toEqual({ start: "2027-02-05", end: "2027-02-20" });
    const days = await lake.run(asha, (c) => meals.getDays(c, "2027-02-04", "2027-02-05"));
    expect(days.map((d) => d.slots.length)).toEqual([0, 3]);
    // Soap bought before the first day is shared by everyone, not charged to the buyer alone.
    await lake.run(asha, (c) =>
      money.addExpense(c, { date: "2027-02-01", amount: "300", category: "common", description: "Soap" }),
    );
    expect((await lake.view()).rows.map((x) => x.commonShare)).toEqual([15000, 15000]);
  });

  it("calculates up to any date, or only between two dates", async () => {
    at("2027-02-10 21:00");
    await lake.run(asha, (c) =>
      money.addExpense(c, { date: "2027-02-10", amount: "3,000", category: "meal", description: "Rice" }),
    );
    const now = await lake.view();
    expect([now.live, now.totalUnits, now.rate]).toEqual([true, 3000, 10000]);
    expect(await lake.closing()).toEqual({ Asha: 165000, Bela: -165000 });

    const early = await lake.view({ to: "2027-02-07" });
    expect([early.live, early.to, early.totalUnits, early.mealTotal]).toEqual([false, "2027-02-07", 1500, 0]);
    expect(await lake.closing({ to: "2027-02-07" })).toEqual({ Asha: 15000, Bela: -15000 });

    const range = await lake.view({ from: "2027-02-10", to: "2027-02-05" }); // either order
    expect([range.mode, range.from, range.to, range.commonTotal]).toEqual(["range", "2027-02-05", "2027-02-10", 0]);
    expect(await lake.closing({ from: "2027-02-05", to: "2027-02-10" })).toEqual({ Asha: 150000, Bela: -150000 });
  });

  it("closes the period on the chosen date and repeats on that day", async () => {
    at("2027-02-21 09:00");
    const r = await lake.view();
    expect(r.period).toEqual({ start: "2027-02-21", end: "2027-03-20" });
    expect(r.history).toMatchObject([{ start: "2027-02-05", end: "2027-02-20", rate: 3750, myClosing: 165000 }]);
    expect((await listNotifications(asha))[0].title).toBe("Final calculation is ready");
    expect(await lake.closing()).toEqual({ Asha: 165000, Bela: -165000 });
  });

  it("shows a past bill as paid once it is paid, and refuses a double entry", async () => {
    const bill = async () => (await lake.view({ period: "2027-02-05" })).transfers;
    const due = async () => Object.fromEntries((await lake.view({ period: "2027-02-05" })).rows.map((r) => [r.name, r.due]));
    expect(await bill()).toMatchObject([{ amount: 165000 }]);
    expect(await due()).toEqual({ Asha: 165000, Bela: -165000 });
    const [{ fromId, toId }] = await bill();
    const payment = { fromId, toId, amount: "1650", date: "2027-02-21" };
    await lake.run(asha, (c) => money.addPayment(c, payment));
    await expect(lake.run(asha, (c) => money.addPayment(c, payment))).rejects.toThrow("just recorded");
    expect(await bill()).toEqual([]);
    expect(await due()).toEqual({ Asha: 0, Bela: 0 });
    expect((await lake.view({ period: "2027-02-05" })).paidSince).toMatchObject([{ amount: 165000 }]);
    expect(await lake.closing()).toEqual({ Asha: 0, Bela: 0 });
    // The bill itself still shows what was owed on the day.
    expect(await lake.closing({ period: "2027-02-05" })).toEqual({ Asha: 165000, Bela: -165000 });
  });

  it("closes and reopens a finished period only", async () => {
    await expect(lake.run(asha, (c) => mess.setPeriodClosed(c, { end: "2027-03-20", closed: true }))).rejects.toThrow(
      "after its final calculation date",
    );
    await lake.run(asha, (c) => mess.setPeriodClosed(c, { end: "2027-02-20", closed: true }));
    const late = { date: "2027-02-15", amount: "10", category: "meal", description: "Salt" };
    await expect(lake.run(asha, (c) => money.addExpense(c, late))).rejects.toThrow("closed");
    await lake.run(asha, (c) => mess.setPeriodClosed(c, { end: "2027-02-20", closed: false }));
    expect((await lake.state()).closedThrough).toBeNull();
  });

  it("changes the final date without touching finished periods", async () => {
    await expect(lake.run(asha, (c) => mess.setFinalDate(c, { date: "2027-02-01" }))).rejects.toThrow("or later");
    await lake.run(asha, (c) => mess.setFinalDate(c, { date: null }));
    expect((await lake.view()).period.end).toBe("2027-02-28");
    at("2027-02-23 09:00");
    // A date that has already passed finishes the period at once.
    await lake.run(asha, (c) => mess.setFinalDate(c, { date: "2027-02-22" }));
    const state = await lake.state();
    expect([state.periodEnds, state.periodEnd, state.closeDay]).toEqual([["2027-02-20", "2027-02-22"], "2027-03-22", 22]);
  });

  it("re-splits everyone's common costs when someone's dates are set in the past", async () => {
    await lake.run(asha, (c) =>
      money.addExpense(c, { date: "2027-02-23", amount: "200", category: "common", description: "Gas" }),
    );
    at("2027-02-24 21:00");
    await lake.run(asha, (c) => mess.addMember(c, { name: "Chitra", pattern: all, joinedDate: "2027-02-23" }));
    await lake.run(asha, (c) =>
      money.addExpense(c, { date: "2027-02-24", amount: "90", category: "common", description: "Matches" }),
    );
    let rows = (await lake.view()).rows;
    expect(rows.map((x) => [x.name, x.units, x.commonShare])).toEqual([
      ["Asha", 500, 9667],
      ["Bela", 500, 9667],
      ["Chitra", 500, 9666],
    ]);
    const chitra = rows[2].memberId;
    await lake.run(asha, (c) => mess.removeMember(c, { memberId: chitra, date: "2027-02-23" }));
    rows = (await lake.view()).rows;
    expect(rows.map((x) => [x.name, x.units, x.commonShare])).toEqual([
      ["Asha", 500, 11167],
      ["Bela", 500, 11167],
      ["Chitra", 250, 6666],
    ]);
    expect(rows.reduce((a, x) => a + x.commonShare, 0)).toBe(29000);
  });

  it("drops the pending requests of someone who has left", async () => {
    const code = (await lake.state()).inviteCode;
    const invite = await mess.getInvite(code);
    await mess.joinMess(bela, { code, claimId: invite!.unclaimed.find((m) => m.name === "Bela")!.id });
    at("2027-02-25 09:00");
    await lake.run(bela, (c) => meals.requestChange(c, { date: "2027-02-25", slot: "breakfast", wantEat: false }));
    const [request] = (await lake.run(asha, meals.getPending)).requests;
    await lake.run(asha, (c) => mess.removeMember(c, { memberId: request.memberId, date: "2027-02-24" }));
    await expect(lake.run(asha, (c) => meals.decideRequest(c, { id: request.id, approve: true }))).rejects.toThrow(
      "no longer pending",
    );
  });

  it("carries bazar that had no meals into the next period", async () => {
    at("2027-03-31 23:00");
    const dan = await newUser("01800000003");
    // Set up on the last evening of the month: period one has bazar but no meals.
    const hill = await openMess(dan, { startDate: "2027-03-31" });
    await hill.run(dan, (c) =>
      money.addExpense(c, { date: "2027-03-31", amount: "500", category: "meal", description: "Rice" }),
    );
    expect([(await hill.view()).unshared, (await hill.view()).transfers]).toEqual([50000, []]);

    at("2027-04-02 21:00");
    const april = await hill.view();
    expect([april.broughtForward, april.totalUnits, april.rate, april.unshared]).toEqual([50000, 1000, 5000, 0]);
    expect(await hill.closing()).toEqual({ Asha: 25000, Bela: -25000 });
  });

  it("fills in the days since an earlier start date", async () => {
    at("2027-04-02 10:00");
    const eli = await newUser("01800000004");
    const park = await openMess(eli, { startDate: "2027-03-10" });
    expect((await park.state()).periodEnds).toEqual(["2027-03-31"]);
    const march = await park.view({ period: "2027-03-10" });
    expect([march.finished, march.totalUnits]).toEqual([true, 2 * 22 * 250]);
    await expect(openMess(eli, { startDate: "2028-01-01" })).rejects.toThrow("two months ahead");
    await expect(openMess(eli, { startDate: "2027-04-02", finalDate: "2027-04-01" })).rejects.toThrow("or later");
  });
});

describe("who decides the menu", () => {
  // Asha is the admin. Bela shops on Fridays. Chitra and Dipu are ordinary members.
  let asha = "";
  let bela = "";
  let chitra = "";
  let dipu = "";
  let hill: Awaited<ReturnType<typeof openMess>>;
  const who: Record<string, string> = {};
  const food: Record<string, string> = {};

  const meal = async (date: string, key: string) =>
    (await hill.run(asha, (c) => meals.getDays(c, date, date)))[0].slots.find((x) => x.slot === key)!;
  const open = (userId: string) => hill.run(userId, (c) => votes.listMenuRequests(c));
  const ask = (userId: string, date: string, slot: "lunch" | "dinner", input: object) =>
    hill.run(userId, (c) => votes.requestMenu(c, { date, slot, foodId: null, ...input }));
  const vote = (userId: string, id: string, agree: boolean) => hill.run(userId, (c) => votes.voteMenu(c, { id, agree }));

  beforeAll(async () => {
    at("2027-04-01 06:00"); // a Thursday
    asha = await newUser("01900000001");
    bela = await newUser("01900000002");
    chitra = await newUser("01900000003");
    dipu = await newUser("01900000004");
    hill = await openMess(asha, {
      startDate: "2027-04-01",
      members: ["Bela", "Chitra", "Dipu"].map((name) => ({ name, pattern: all })),
      foods: [
        { key: "egg", name: "Rice + Egg", units: 50 },
        { key: "fish", name: "Rice + Fish", units: 100 },
      ],
      routine: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slot: "lunch" as const, foodKey: "fish" })),
      duty: [{ weekday: 5, member: 1 }],
    });
    const code = (await hill.state()).inviteCode;
    const unclaimed = (await mess.getInvite(code))!.unclaimed;
    for (const [userId, name] of [
      [bela, "Bela"],
      [chitra, "Chitra"],
      [dipu, "Dipu"],
    ]) {
      await mess.joinMess(userId, { code, claimId: unclaimed.find((m) => m.name === name)!.id });
    }
    for (const m of await hill.run(asha, async (c) => (await import("@/server/ctx")).listMembers(c))) who[m.name] = m.id;
    for (const slot of (await hill.run(asha, (c) => meals.getDays(c, "2027-04-01", "2027-04-01")))[0].slots) {
      if (slot.slot === "lunch") food.fish = slot.foodId!;
    }
    food.egg = await hill.run(asha, async (c) => {
      const { loadMenuData } = await import("@/server/finalize");
      return [...(await loadMenuData(c.db, c.mess.id)).foodMap.values()].find((f) => f.name === "Rice + Egg")!.id;
    });
  });

  it("lets only that day's market person change the menu", async () => {
    const change = (userId: string, date: string) =>
      hill.run(userId, (c) => menu.setDayMenu(c, { date, slot: "lunch", foodId: food.egg }));
    // Friday is Bela's: not even the admin may change it.
    await expect(change(asha, "2027-04-02")).rejects.toThrow("market person");
    await expect(change(chitra, "2027-04-02")).rejects.toThrow("market person");
    await change(bela, "2027-04-02");
    expect((await meal("2027-04-02", "lunch")).foodName).toBe("Rice + Egg");
    // Nobody has Thursday, so the admin looks after it.
    await expect(change(chitra, "2027-04-08")).rejects.toThrow("market person");
    await change(asha, "2027-04-08");
    // Someone who can change it has no reason to ask.
    await expect(ask(bela, "2027-04-09", "lunch", { foodId: food.egg })).rejects.toThrow("just change it");
  });

  it("lets only an admin change market duty", async () => {
    await expect(
      hill.run(bela, (c) => setDateDuty(c, { date: "2027-04-02", memberId: who.Chitra })),
    ).rejects.toThrow("admin");
    await expect(
      hill.run(bela, (c) => saveWeeklyDuty(c, { duty: [{ weekday: 5, memberId: who.Chitra }] })),
    ).rejects.toThrow("admin");
    await hill.run(asha, (c) => setDateDuty(c, { date: "2027-04-30", memberId: who.Chitra }));
    expect((await hill.run(asha, (c) => meals.getDays(c, "2027-04-30", "2027-04-30")))[0].dutyId).toBe(who.Chitra);
  });

  it("changes the menu once most members agree", async () => {
    expect(await ask(chitra, "2027-04-02", "dinner", { newFood: { name: "Khichuri", units: 75 } })).toBe("open");
    await expect(ask(dipu, "2027-04-02", "dinner", { foodId: food.fish })).rejects.toThrow("already a request");
    const [request] = await open(asha);
    expect([request.food, request.yes, request.needed, request.voters]).toEqual(["Khichuri", 1, 3, 4]);
    expect([request.canVote, request.decides]).toEqual([true, false]);
    await expect(vote(chitra, request.id, true)).rejects.toThrow("Withdraw");

    expect(await vote(asha, request.id, true)).toBe("open");
    expect(await vote(asha, request.id, true)).toBe("open"); // a second tap is not a second vote
    expect((await meal("2027-04-02", "dinner")).foodName).toBe("");
    expect(await vote(dipu, request.id, true)).toBe("passed");
    expect(await meal("2027-04-02", "dinner")).toMatchObject({ foodName: "Khichuri", units: 75 });
    const news = await hill.run(asha, (c) => meals.getAnnouncements(c, "2027-04-02"));
    expect(news.map((n) => n.body)).toContain("Khichuri (0.75 meal). 3 of 4 members agreed");
    expect(await open(asha)).toHaveLength(0);
    await expect(vote(bela, request.id, false)).rejects.toThrow("already over");
  });

  it("drops a request that can no longer get most of the votes", async () => {
    await ask(chitra, "2027-04-07", "lunch", { foodId: food.egg });
    const [request] = await open(dipu);
    expect(await vote(dipu, request.id, false)).toBe("open");
    expect(await vote(bela, request.id, false)).toBe("rejected");
    expect((await meal("2027-04-07", "lunch")).foodName).toBe("Rice + Fish");
    expect((await listNotifications(chitra)).map((n) => n.title)).toContain("Your menu request did not pass");
  });

  it("lets the market person accept at once, and a direct change ends the vote", async () => {
    await ask(chitra, "2027-04-16", "lunch", { foodId: food.egg });
    const [first] = await open(bela);
    expect(first.decides).toBe(true);
    expect(await vote(bela, first.id, true)).toBe("passed");
    expect((await meal("2027-04-16", "lunch")).foodName).toBe("Rice + Egg");

    // Being handed the market day after asking does not let other people's "no" count as your yes.
    await ask(chitra, "2027-04-14", "lunch", { foodId: food.egg });
    const [handed] = await open(dipu);
    await hill.run(asha, (c) => setDateDuty(c, { date: "2027-04-14", memberId: who.Chitra }));
    expect(await vote(dipu, handed.id, false)).toBe("open");
    await hill.run(chitra, (c) => votes.withdrawMenu(c, { id: handed.id }));

    await ask(dipu, "2027-04-16", "dinner", { newFood: { name: "Noodles", units: 50 } });
    await hill.run(bela, (c) => menu.setDayMenu(c, { date: "2027-04-16", slot: "dinner", foodId: food.fish }));
    expect(await open(asha)).toHaveLength(0);
    // Adding the same dish twice is refused.
    await expect(ask(dipu, "2027-04-17", "dinner", { newFood: { name: "rice + egg", units: 50 } })).rejects.toThrow(
      "already on the food list",
    );
  });

  it("ends the vote when the meal is locked, and lets the asker withdraw", async () => {
    await ask(chitra, "2027-04-03", "lunch", { foodId: food.egg });
    await ask(dipu, "2027-04-03", "dinner", { foodId: food.egg });
    const [lunch, dinner] = await open(asha);
    await expect(hill.run(asha, (c) => votes.withdrawMenu(c, { id: dinner.id }))).rejects.toThrow("asked");
    await hill.run(dipu, (c) => votes.withdrawMenu(c, { id: dinner.id }));

    at("2027-04-03 10:30"); // lunch locked at 10:00
    await expect(vote(asha, lunch.id, true)).rejects.toThrow("locked");
    expect(await open(asha)).toHaveLength(0);
    const past = await hill.run(asha, (c) => votes.listMenuRequests(c, "2027-04-01"));
    expect(past.find((r) => r.id === lunch.id)?.state).toBe("expired");
    expect((await meal("2027-04-03", "lunch")).foodName).toBe("Rice + Fish");
  });
});
