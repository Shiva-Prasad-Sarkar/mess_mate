/**
 * Accounting periods: every period ends with a "final calculation" date, either the last day
 * of the month or a fixed day of the month chosen by the mess.
 */
import { addDays, addMonths, monthEnd, monthOf } from "./time";

export type Period = { start: string; end: string };

/** How far ahead of the period's start a chosen final calculation date may be. */
export const MAX_PERIOD_DAYS = 92;

/** `day` of `month`, or the month's last day when it is shorter. */
function dayInMonth(month: string, day: number): string {
  const last = monthEnd(month);
  return day >= Number(last.slice(8)) ? last : `${month}-${String(day).padStart(2, "0")}`;
}

/** The first final calculation date on or after `start`. closeDay null = the end of the month. */
export function periodEndFor(start: string, closeDay: number | null): string {
  const month = monthOf(start);
  if (closeDay === null) return monthEnd(month);
  const thisMonth = dayInMonth(month, closeDay);
  return thisMonth >= start ? thisMonth : dayInMonth(addMonths(month, 1), closeDay);
}

export type PeriodState = {
  startDate: string;
  closeDay: number | null;
  periodEnd: string | null;
  periodEnds: string[];
};

/** Finished periods followed by the running one, oldest first. */
export function listPeriods(state: PeriodState): Period[] {
  let start = state.startDate;
  const out: Period[] = [];
  for (const end of state.periodEnds) {
    out.push({ start, end });
    start = addDays(end, 1);
  }
  out.push({ start, end: state.periodEnd ?? periodEndFor(start, state.closeDay) });
  return out;
}

/** Moves periods that are over into the history, so the running one ends today or later. */
export function rollPeriods(state: PeriodState, today: string) {
  const periodEnds = [...state.periodEnds];
  const last = periodEnds.at(-1);
  let start = last ? addDays(last, 1) : state.startDate;
  let periodEnd = state.periodEnd ?? periodEndFor(start, state.closeDay);
  const finished: Period[] = [];
  while (periodEnd < today) {
    finished.push({ start, end: periodEnd });
    periodEnds.push(periodEnd);
    start = addDays(periodEnd, 1);
    periodEnd = periodEndFor(start, state.closeDay);
  }
  return { periodEnds, periodEnd, finished };
}
