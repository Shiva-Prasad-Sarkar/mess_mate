import { describe, expect, it } from "vitest";
import { allocate, formatMoney, parseMoney } from "@/lib/money";
import { listPeriods, periodEndFor, rollPeriods } from "@/lib/periods";
import { computePeriod, suggestTransfers, trackTransfers } from "@/lib/settlement";
import { addDays, addMonths, formatRange, formatTime, localNow, monthEnd, weekdayOf } from "@/lib/time";
import { cutoffStamp, DEFAULT_SLOTS, patternAllows } from "@/lib/meals";
import { normalizeLogin } from "@/server/auth";
import { isPushEndpoint } from "@/server/push";

describe("time", () => {
  it("reads the wall clock of the mess time zone", () => {
    expect(localNow("Asia/Dhaka", new Date("2026-12-31T19:30:00Z")).stamp).toBe("2027-01-01 01:30");
  });
  it("does calendar arithmetic", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(monthEnd("2028-02")).toBe("2028-02-29");
    expect(weekdayOf("2026-12-27")).toBe(0);
    expect(formatTime("17:00")).toBe("5:00 PM");
  });
  it("supports a cutoff on the night before", () => {
    expect(cutoffStamp("2026-12-10", { ...DEFAULT_SLOTS.breakfast, cutoff: "22:00", dayOffset: -1 })).toBe(
      "2026-12-09 22:00",
    );
  });
  it("reads weekday patterns", () => {
    const fridayOnly = { breakfast: 0, lunch: 1 << 5, dinner: 127 };
    expect(patternAllows(fridayOnly, "lunch", "2026-12-25")).toBe(true);
    expect(patternAllows(fridayOnly, "lunch", "2026-12-26")).toBe(false);
  });
});

describe("money", () => {
  it("splits without losing a paisa", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(100, [0, 0])).toEqual([0, 0]);
    for (const total of [1, 999, 150050]) {
      const parts = allocate(total, [950, 950, 350, 700, 0]);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
      expect(parts[4]).toBe(0);
    }
  });
  it("parses and prints amounts", () => {
    expect(parseMoney("1,250.50")).toBe(125050);
    expect(parseMoney("0")).toBeNull();
    expect(parseMoney("-5")).toBeNull();
    expect(parseMoney("12.345")).toBeNull();
    // A comma that does not group thousands is refused, never silently read as a bigger number.
    expect(parseMoney("12,50")).toBeNull();
    expect(parseMoney("1,00,000")).toBe(10_000_000);
    expect(formatMoney(-125050)).toBe("-৳1,250.50");
    expect(formatMoney(100000)).toBe("৳1,000");
  });
});

describe("settlement", () => {
  it("charges meals by units and splits common cost equally", () => {
    const result = computePeriod({
      memberIds: ["a", "b"],
      units: { a: 300, b: 100 },
      expenses: [
        { payerId: "b", amount: 4000, category: "meal", participants: [] },
        { payerId: "a", amount: 1000, category: "common", participants: ["a", "b"] },
      ],
      payments: [],
    });
    expect(result.rate).toBe(1000);
    expect(result.rows.map((r) => r.net)).toEqual([-2500, 2500]);
    expect(suggestTransfers(result.rows.map((r) => ({ memberId: r.memberId, amount: r.net })))).toEqual([
      { fromId: "a", toId: "b", amount: 2500 },
    ]);
  });
});

describe("periods", () => {
  it("ends on the chosen day, or the last day of shorter months", () => {
    expect(periodEndFor("2026-12-05", null)).toBe("2026-12-31");
    expect(periodEndFor("2026-12-05", 25)).toBe("2026-12-25");
    expect(periodEndFor("2026-12-26", 25)).toBe("2027-01-25");
    expect(periodEndFor("2027-02-01", 31)).toBe("2027-02-28");
    expect(periodEndFor("2027-03-01", 31)).toBe("2027-03-31");
  });
  it("leaves finished periods where they were", () => {
    const state = { startDate: "2026-12-27", closeDay: null, periodEnd: null, periodEnds: [] };
    const rolled = rollPeriods(state, "2027-02-03");
    expect([rolled.periodEnds, rolled.periodEnd]).toEqual([["2026-12-31", "2027-01-31"], "2027-02-28"]);
    expect(listPeriods({ ...state, ...rolled, closeDay: 10, periodEnd: "2027-02-10" })).toEqual([
      { start: "2026-12-27", end: "2026-12-31" },
      { start: "2027-01-01", end: "2027-01-31" },
      { start: "2027-02-01", end: "2027-02-10" },
    ]);
  });
  it("writes date ranges briefly", () => {
    expect(formatRange("2026-12-01", "2026-12-31")).toBe("1 – 31 Dec 2026");
    expect(formatRange("2026-11-26", "2026-12-25")).toBe("26 Nov – 25 Dec 2026");
    expect(formatRange("2026-12-26", "2027-01-25")).toBe("26 Dec 2026 – 25 Jan 2027");
  });
});

describe("paying a past bill", () => {
  const balances = [
    { memberId: "a", amount: -300 },
    { memberId: "b", amount: -200 },
    { memberId: "c", amount: 500 },
  ];
  const left = (...payments: [string, string, number][]) =>
    trackTransfers(balances, payments.map(([fromId, toId, amount]) => ({ fromId, toId, amount }))).map(
      (t) => `${t.fromId}>${t.toId}:${t.amount}`,
    );

  it("counts what was paid since", () => {
    expect(left()).toEqual(["a>c:300", "b>c:200"]);
    expect(left(["a", "c", 100])).toEqual(["a>c:200", "b>c:200"]);
    expect(left(["a", "c", 300], ["b", "c", 200])).toEqual([]);
  });
  it("treats anything above the bill as an advance, not as someone else's payment", () => {
    expect(left(["a", "c", 900])).toEqual(["b>c:200"]);
    expect(left(["c", "a", 50])).toEqual(["a>c:300", "b>c:200"]);
  });
  it("asks whoever received the money by mistake to pass it on", () => {
    expect(left(["a", "b", 300])).toEqual(["b>c:500"]);
  });
});

describe("inputs", () => {
  it("treats every way of writing a Bangladeshi number as the same login", () => {
    for (const form of ["01712-345678", "+880 1712 345678", "8801712345678"]) {
      expect(normalizeLogin(form)).toBe("01712345678");
    }
    expect(normalizeLogin("  Me@Example.COM ")).toBe("me@example.com");
  });
  it("only pushes to real push services", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isPushEndpoint("http://fcm.googleapis.com/x")).toBe(false);
    expect(isPushEndpoint("https://evil.example.com/googleapis.com")).toBe(false);
    expect(isPushEndpoint("https://127.0.0.1/x")).toBe(false);
  });
});
