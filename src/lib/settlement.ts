import { allocate } from "./money";

export type SettlementExpense = {
  payerId: string;
  amount: number;
  category: "meal" | "common";
  /** Members who share a common expense (ignored for meal expenses). */
  participants: string[];
};

export type SettlementPayment = { fromId: string; toId: string; amount: number };

export type PeriodInput = {
  memberIds: string[];
  /** Meal units (hundredths) per member. */
  units: Record<string, number>;
  expenses: SettlementExpense[];
  payments: SettlementPayment[];
  /** Bazar from an earlier period that had no meals to be charged to. */
  broughtForward?: number;
};

export type MemberMoney = {
  memberId: string;
  units: number;
  mealCost: number;
  commonShare: number;
  spent: number;
  paidOut: number;
  received: number;
  /** spent - mealCost - commonShare + paidOut - received. Positive = should get money. */
  net: number;
};

export type PeriodResult = {
  /** Bazar bought in this period. */
  mealTotal: number;
  commonTotal: number;
  totalUnits: number;
  broughtForward: number;
  /** Bazar not charged to anyone because no meal was counted. It moves to the next period. */
  unshared: number;
  /** Minor units per one meal. */
  rate: number;
  rows: MemberMoney[];
};

export function computePeriod(input: PeriodInput): PeriodResult {
  const ids = input.memberIds;
  const index = new Map(ids.map((id, i) => [id, i]));
  const rows: MemberMoney[] = ids.map((memberId) => ({
    memberId,
    units: input.units[memberId] ?? 0,
    mealCost: 0,
    commonShare: 0,
    spent: 0,
    paidOut: 0,
    received: 0,
    net: 0,
  }));
  const row = (id: string) => {
    const i = index.get(id);
    return i === undefined ? undefined : rows[i];
  };

  let mealTotal = 0;
  let commonTotal = 0;
  for (const e of input.expenses) {
    const payer = row(e.payerId);
    if (payer) payer.spent += e.amount;
    if (e.category === "meal") {
      mealTotal += e.amount;
      continue;
    }
    commonTotal += e.amount;
    const sharers = e.participants.filter((id) => index.has(id));
    const shared = sharers.length > 0 ? sharers : [e.payerId];
    const parts = allocate(e.amount, shared.map(() => 1));
    shared.forEach((id, i) => {
      const r = row(id);
      if (r) r.commonShare += parts[i];
    });
  }

  const totalUnits = rows.reduce((a, r) => a + r.units, 0);
  const broughtForward = input.broughtForward ?? 0;
  const pool = mealTotal + broughtForward;
  const costs = allocate(pool, rows.map((r) => r.units));
  rows.forEach((r, i) => (r.mealCost = costs[i]));

  for (const p of input.payments) {
    const from = row(p.fromId);
    const to = row(p.toId);
    if (from) from.paidOut += p.amount;
    if (to) to.received += p.amount;
  }

  for (const r of rows) r.net = r.spent - r.mealCost - r.commonShare + r.paidOut - r.received;

  return {
    mealTotal,
    commonTotal,
    totalUnits,
    broughtForward,
    unshared: totalUnits > 0 ? 0 : pool,
    rate: totalUnits > 0 ? (pool * 100) / totalUnits : 0,
    rows,
  };
}

export type Transfer = { fromId: string; toId: string; amount: number };

/** Smallest practical set of "X pays Y" transfers that clears the balances. */
export function suggestTransfers(balances: { memberId: string; amount: number }[]): Transfer[] {
  const get = balances.filter((b) => b.amount > 0).map((b) => ({ ...b }));
  const pay = balances.filter((b) => b.amount < 0).map((b) => ({ memberId: b.memberId, amount: -b.amount }));
  get.sort((a, b) => b.amount - a.amount);
  pay.sort((a, b) => b.amount - a.amount);
  const out: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < get.length && j < pay.length) {
    const amount = Math.min(get[i].amount, pay[j].amount);
    if (amount > 0) out.push({ fromId: pay[j].memberId, toId: get[i].memberId, amount });
    get[i].amount -= amount;
    pay[j].amount -= amount;
    if (get[i].amount === 0) i++;
    if (pay[j].amount === 0) j++;
  }
  return out;
}

/**
 * What is left of each balance of a past calculation after the payments made since, so that
 * nobody pays the same bill twice. A payment only counts up to what the payer still owed on
 * that bill; anything above it is an advance towards later periods.
 */
export function openBalances(
  balances: { memberId: string; amount: number }[],
  laterPayments: SettlementPayment[],
): Map<string, number> {
  const open = new Map(balances.map((b) => [b.memberId, b.amount]));
  for (const p of laterPayments) {
    const counted = Math.min(p.amount, Math.max(0, -(open.get(p.fromId) ?? 0)));
    open.set(p.fromId, (open.get(p.fromId) ?? 0) + counted);
    // Paying someone who is owed nothing leaves them holding the money for those who are.
    open.set(p.toId, (open.get(p.toId) ?? 0) - counted);
  }
  return open;
}

/** "Who pays whom" for a past calculation, after what has been paid since. */
export function trackTransfers(
  balances: { memberId: string; amount: number }[],
  laterPayments: SettlementPayment[],
): Transfer[] {
  return suggestTransfers([...openBalances(balances, laterPayments)].map(([memberId, amount]) => ({ memberId, amount })));
}
