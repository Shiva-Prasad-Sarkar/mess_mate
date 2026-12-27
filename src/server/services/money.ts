/** Expenses, payments between members and the settlement of each period or date range. */
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { daySlots, expenses, guests, meals, payments, type Expense, type Payment } from "@/db/schema";
import type { SlotKey } from "@/lib/meals";
import { formatMoney, parseMoney } from "@/lib/money";
import { listPeriods, type Period } from "@/lib/periods";
import { computePeriod, openBalances, suggestTransfers, type PeriodResult, type Transfer } from "@/lib/settlement";
import { addDays, formatDay, isDate } from "@/lib/time";
import {
  assertOpen,
  getMember,
  isAdmin,
  listMembers,
  log,
  notify,
  requireActive,
  type Ctx,
} from "../ctx";
import { activeOn, slotKey } from "../finalize";
import { clock, fail, justNow, newId, parse } from "../util";
import { zDate, zId, zNote } from "./schemas";

const zAmount = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const minor = parseMoney(v);
  if (minor === null) {
    ctx.addIssue({ code: "custom", message: "Enter a valid amount" });
    return z.NEVER;
  }
  return minor;
});

const expenseSchema = z.object({
  date: zDate,
  amount: zAmount,
  category: z.enum(["meal", "common"]),
  description: z.string().trim().min(1, "Write what you bought").max(160),
  payerId: zId.optional(),
  splitIds: z.array(zId).max(60).nullish(),
});

function checkDate(ctx: Ctx, date: string) {
  if (date > ctx.now.date) fail("The date cannot be in the future");
  // Shopping done shortly before the first meal day is normal; it goes into the first period.
  const first = ctx.mess.startDate < ctx.now.date ? ctx.mess.startDate : ctx.now.date;
  if (date < addDays(first, -31)) fail("That is long before the mess started");
  assertOpen(ctx, date);
}

/**
 * Who shares a common cost. The list is saved with the expense (by default: everyone in the
 * mess on that date), so people who join or leave later never change an old split.
 */
async function cleanSplit(ctx: Ctx, date: string, category: string, splitIds: string[] | null | undefined) {
  if (category !== "common") return null;
  const members = await listMembers(ctx);
  // A cost from before the first meal day is shared by the people who were there on that first day.
  const on = date < ctx.mess.startDate ? ctx.mess.startDate : date;
  if (!splitIds?.length) return members.filter((m) => activeOn(m, on)).map((m) => m.id);
  const chosen = [...new Set(splitIds)];
  if (chosen.some((id) => !members.some((m) => m.id === id))) fail("Member not found");
  return chosen;
}

const kind = (category: string) => (category === "meal" ? "bazar" : "common cost");

export async function addExpense(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(expenseSchema, input);
  checkDate(ctx, data.date);
  let payer = ctx.me;
  if (data.payerId && data.payerId !== ctx.me.id) {
    if (!isAdmin(ctx)) fail("Only an admin can add an expense for someone else");
    payer = await getMember(ctx, data.payerId);
  }
  const [repeat] = await ctx.db
    .select({ id: expenses.id })
    .from(expenses)
    .where(
      and(
        eq(expenses.messId, ctx.mess.id),
        eq(expenses.payerId, payer.id),
        eq(expenses.date, data.date),
        eq(expenses.amount, data.amount),
        eq(expenses.category, data.category),
        eq(expenses.description, data.description),
        isNull(expenses.deletedAt),
        gt(expenses.createdAt, justNow()),
      ),
    )
    .limit(1);
  if (repeat) fail("This expense was just added. Check the list before adding it again.");
  await ctx.db.insert(expenses).values({
    id: newId(),
    messId: ctx.mess.id,
    payerId: payer.id,
    date: data.date,
    amount: data.amount,
    category: data.category,
    description: data.description,
    splitIds: await cleanSplit(ctx, data.date, data.category, data.splitIds),
    createdBy: ctx.me.id,
    createdAt: clock(),
  });
  const money = formatMoney(data.amount, ctx.mess.currency);
  await log(ctx, `${ctx.me.name} added ${money} ${kind(data.category)} paid by ${payer.name}: ${data.description}`);
  await notify(ctx, "all", {
    title: `${payer.name} spent ${money} (${kind(data.category)})`,
    body: data.description,
    url: "/money?tab=expenses",
  });
}

async function editableExpense(ctx: Ctx, id: string): Promise<Expense> {
  requireActive(ctx);
  const [row] = await ctx.db
    .select()
    .from(expenses)
    .where(and(eq(expenses.id, id), eq(expenses.messId, ctx.mess.id), isNull(expenses.deletedAt)));
  if (!row) fail("Expense not found");
  if (!isAdmin(ctx) && row.createdBy !== ctx.me.id && row.payerId !== ctx.me.id) {
    fail("Only the person who paid or an admin can change this");
  }
  assertOpen(ctx, row.date);
  return row;
}

export async function updateExpense(ctx: Ctx, input: unknown) {
  const data = parse(expenseSchema.omit({ payerId: true }).extend({ id: zId }), input);
  const before = await editableExpense(ctx, data.id);
  checkDate(ctx, data.date);
  await ctx.db
    .update(expenses)
    .set({
      date: data.date,
      amount: data.amount,
      category: data.category,
      description: data.description,
      splitIds: await cleanSplit(ctx, data.date, data.category, data.splitIds),
    })
    .where(eq(expenses.id, before.id));
  const change = `${formatMoney(before.amount, ctx.mess.currency)} → ${formatMoney(data.amount, ctx.mess.currency)}`;
  await log(ctx, `${ctx.me.name} edited an expense (${change}): ${data.description}`);
  await notify(ctx, [before.payerId], { title: "Your expense was edited", body: `${data.description}: ${change}`, url: "/money?tab=expenses" });
}

export async function deleteExpense(ctx: Ctx, input: unknown) {
  const data = parse(z.object({ id: zId }), input);
  const row = await editableExpense(ctx, data.id);
  await ctx.db.update(expenses).set({ deletedAt: clock() }).where(eq(expenses.id, row.id));
  const money = formatMoney(row.amount, ctx.mess.currency);
  await log(ctx, `${ctx.me.name} deleted the ${money} expense: ${row.description}`);
  await notify(ctx, [row.payerId], { title: `Your ${money} expense was deleted`, body: row.description, url: "/money?tab=expenses" });
}

const paymentSchema = z.object({ fromId: zId, toId: zId, amount: zAmount, date: zDate, note: zNote });

/** Only the person who received the money (or an admin) can record it, so nobody can claim to have paid. */
export async function addPayment(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(paymentSchema, input);
  if (!isAdmin(ctx) && data.toId !== ctx.me.id) fail("Only the receiver or an admin can record a payment");
  if (data.fromId === data.toId) fail("Pick two different members");
  checkDate(ctx, data.date);
  const from = await getMember(ctx, data.fromId);
  const to = await getMember(ctx, data.toId);
  const [repeat] = await ctx.db
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.messId, ctx.mess.id),
        eq(payments.fromId, from.id),
        eq(payments.toId, to.id),
        eq(payments.date, data.date),
        eq(payments.amount, data.amount),
        isNull(payments.deletedAt),
        gt(payments.createdAt, justNow()),
      ),
    )
    .limit(1);
  if (repeat) fail("This payment was just recorded. Check the list before recording it again.");
  await ctx.db.insert(payments).values({
    id: newId(),
    messId: ctx.mess.id,
    fromId: from.id,
    toId: to.id,
    amount: data.amount,
    date: data.date,
    note: data.note,
    createdBy: ctx.me.id,
    createdAt: clock(),
  });
  const money = formatMoney(data.amount, ctx.mess.currency);
  await log(ctx, `${ctx.me.name} recorded that ${from.name} paid ${to.name} ${money}`);
  await notify(ctx, [from.id, to.id], {
    title: `Payment recorded: ${from.name} paid ${to.name} ${money}`,
    body: data.note ?? formatDay(data.date),
    url: "/money?tab=payments",
  });
}

export async function deletePayment(ctx: Ctx, input: unknown) {
  requireActive(ctx);
  const data = parse(z.object({ id: zId }), input);
  const [row] = await ctx.db
    .select()
    .from(payments)
    .where(and(eq(payments.id, data.id), eq(payments.messId, ctx.mess.id), isNull(payments.deletedAt)));
  if (!row) fail("Payment not found");
  if (!isAdmin(ctx) && row.createdBy !== ctx.me.id) fail("Only an admin or the person who recorded it can remove it");
  assertOpen(ctx, row.date);
  await ctx.db.update(payments).set({ deletedAt: clock() }).where(eq(payments.id, row.id));
  const money = formatMoney(row.amount, ctx.mess.currency);
  await log(ctx, `${ctx.me.name} removed a ${money} payment record`);
  await notify(ctx, [row.fromId, row.toId], { title: `A ${money} payment record was removed`, url: "/money?tab=payments" });
}

export type ReportRow = {
  memberId: string;
  name: string;
  left: boolean;
  plates: number;
  units: number;
  mealCost: number;
  commonShare: number;
  spent: number;
  paidOut: number;
  received: number;
  /** Balance carried in from earlier periods (always 0 for a date range). */
  opening: number;
  net: number;
  closing: number;
  /** What is left of the closing balance after payments made since (same as closing if none). */
  due: number;
};

export type PeriodSummary = Period & { closed: boolean; mealTotal: number; rate: number; myClosing: number };

/** What to calculate: one period, everything up to a date, or only the days between two dates. */
export type ReportRequest = { period?: string; to?: string; from?: string };

export type Report = {
  mode: "period" | "range";
  /** First and last day counted. */
  from: string;
  to: string;
  today: string;
  /** The period shown (for a date range, the running one). */
  period: Period;
  /** The period is over, so its final calculation is due. */
  finished: boolean;
  closed: boolean;
  /** The figures are the balances as of today. */
  live: boolean;
  previous?: string;
  next?: string;
  mealTotal: number;
  commonTotal: number;
  totalUnits: number;
  broughtForward: number;
  unshared: number;
  rate: number;
  rows: ReportRow[];
  transfers: Transfer[];
  /** For a past calculation: payments made after the last day counted. */
  paidSince: Payment[];
  expenses: Expense[];
  payments: Payment[];
  /** Finished periods, newest first. */
  history: PeriodSummary[];
};

type Records = {
  meals: { memberId: string; date: string; slot: string; count: number }[];
  expenses: Expense[];
  payments: Payment[];
};

export async function getReport(ctx: Ctx, request: ReportRequest = {}): Promise<Report> {
  const messId = ctx.mess.id;
  const today = ctx.now.date;
  const periods = listPeriods(ctx.mess);
  const current = periods.length - 1;

  const members = await listMembers(ctx);
  const slotRows = await ctx.db.select().from(daySlots).where(eq(daySlots.messId, messId));
  const mealRows = await ctx.db.select().from(meals).where(eq(meals.messId, messId));
  const guestRows = await ctx.db.select().from(guests).where(and(eq(guests.messId, messId), eq(guests.status, "approved")));
  const expenseRows = await ctx.db
    .select()
    .from(expenses)
    .where(and(eq(expenses.messId, messId), isNull(expenses.deletedAt)))
    .orderBy(desc(expenses.date), desc(expenses.createdAt));
  const paymentRows = await ctx.db
    .select()
    .from(payments)
    .where(and(eq(payments.messId, messId), isNull(payments.deletedAt)))
    .orderBy(desc(payments.date), desc(payments.createdAt));

  // Value of every locked, cooked meal. Meals not locked yet are not money yet.
  const counted = new Map(
    slotRows.filter((s) => s.finalized && !s.cancelled).map((s) => [slotKey(s.date, s.slot), s.units ?? 0]),
  );
  const allMeals = [
    ...mealRows.filter((r) => r.eat && !r.waived).map((r) => ({ memberId: r.memberId, date: r.date, slot: r.slot, count: 1 })),
    ...guestRows.map((g) => ({ memberId: g.memberId, date: g.date, slot: g.slot, count: g.count })),
  ].filter((m) => counted.has(slotKey(m.date, m.slot)));

  const between = (from: string, to: string): Records => {
    const inside = (r: { date: string }) => r.date >= from && r.date <= to;
    return { meals: allMeals.filter(inside), expenses: expenseRows.filter(inside), payments: paymentRows.filter(inside) };
  };

  const settle = (records: Records, broughtForward: number, opening: Map<string, number>) => {
    const units: Record<string, number> = {};
    const plates: Record<string, number> = {};
    for (const m of records.meals) {
      units[m.memberId] = (units[m.memberId] ?? 0) + counted.get(slotKey(m.date, m.slot as SlotKey))! * m.count;
      plates[m.memberId] = (plates[m.memberId] ?? 0) + m.count;
    }
    const result: PeriodResult = computePeriod({
      memberIds: members.map((x) => x.id),
      units,
      expenses: records.expenses.map((e) => ({
        payerId: e.payerId,
        amount: e.amount,
        category: e.category,
        participants: e.splitIds ?? members.filter((x) => activeOn(x, e.date)).map((x) => x.id),
      })),
      payments: records.payments,
      broughtForward,
    });
    const rows: ReportRow[] = result.rows.map((row, i) => {
      const member = members[i];
      const before = opening.get(row.memberId) ?? 0;
      return {
        ...row,
        name: member.name,
        left: !!member.leftDate,
        plates: plates[row.memberId] ?? 0,
        opening: before,
        closing: before + row.net,
        due: before + row.net,
      };
    });
    return { result, rows };
  };

  const range =
    request.from && request.to && isDate(request.from) && isDate(request.to)
      ? [request.from, request.to].sort()
      : null;
  const asOf = !range && request.to && isDate(request.to) ? request.to : null;
  const periodOf = (date: string) => {
    const i = periods.findIndex((p) => date <= p.end);
    return i === -1 ? current : i;
  };
  let target = current;
  if (asOf) target = periodOf(asOf);
  else if (!range) {
    const wanted = periods.findIndex((p) => p.start === request.period);
    if (wanted !== -1) target = wanted;
  }
  const earliest = (...dates: string[]) => dates.sort()[0];
  const cut = earliest(asOf ?? periods[target].end, periods[target].end, today);

  // Each period is settled in order, so balances and uncharged bazar carry forward.
  let carried = 0;
  const running = new Map<string, number>();
  const history: PeriodSummary[] = [];
  let view = settle({ meals: [], expenses: [], payments: [] }, 0, running);
  for (let i = 0; i <= current; i++) {
    const period = periods[i];
    // The first period also takes anything recorded before the first meal day.
    const start = i === 0 ? "" : period.start;
    const whole = settle(between(start, earliest(period.end, today)), carried, running);
    if (i === target) view = cut >= earliest(period.end, today) ? whole : settle(between(start, cut), carried, running);
    if (i < current) {
      history.unshift({
        ...period,
        closed: !!ctx.mess.closedThrough && period.end <= ctx.mess.closedThrough,
        mealTotal: whole.result.mealTotal,
        rate: whole.result.rate,
        myClosing: whole.rows.find((r) => r.memberId === ctx.me.id)?.closing ?? 0,
      });
    }
    carried = whole.result.unshared;
    for (const r of whole.rows) running.set(r.memberId, r.closing);
  }

  const period = periods[target];
  let shown = between(target === 0 ? "" : period.start, cut);
  let from = earliest(period.start, cut);
  let to = cut;
  if (range) {
    to = earliest(range[1], today);
    from = earliest(range[0], to);
    shown = between(from, to);
    // A date range is only about what those days cost; settling money is left out.
    view = settle({ ...shown, payments: [] }, 0, new Map());
  }

  const balances = view.rows.map((r) => ({ memberId: r.memberId, amount: r.closing }));
  const live = !range && to >= today;
  const paidSince = !range && !live ? paymentRows.filter((p) => p.date > to).reverse() : []; // oldest first
  const open = openBalances(balances, paidSince);
  const transfers = suggestTransfers([...open].map(([memberId, amount]) => ({ memberId, amount })));

  return {
    mode: range ? "range" : "period",
    from,
    to,
    today,
    period,
    finished: period.end < today,
    closed: !!ctx.mess.closedThrough && period.end <= ctx.mess.closedThrough,
    live,
    previous: periods[target - 1]?.start,
    next: periods[target + 1]?.start,
    mealTotal: view.result.mealTotal,
    commonTotal: view.result.commonTotal,
    totalUnits: view.result.totalUnits,
    broughtForward: view.result.broughtForward,
    unshared: view.result.unshared,
    rate: view.result.rate,
    rows: view.rows
      .filter((r) => !r.left || r.units || r.spent || r.commonShare || r.paidOut || r.received || r.opening || r.closing)
      .map((r) => ({ ...r, due: open.get(r.memberId) ?? r.closing })),
    transfers,
    paidSince,
    expenses: shown.expenses,
    payments: shown.payments,
    history,
  };
}
