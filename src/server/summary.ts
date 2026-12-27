/** A calculation as plain text (for chat groups) and CSV (for spreadsheets). */
import { formatUnits } from "@/lib/meals";
import { formatMoney } from "@/lib/money";
import { formatRange } from "@/lib/time";
import type { Report } from "./services/money";

const nameIn = (report: Report) => (id: string) => report.rows.find((r) => r.memberId === id)?.name ?? "?";

const title = (report: Report) =>
  `${formatRange(report.from, report.to)}${report.mode === "range" ? " (these days only)" : ""}`;

export function summaryText(report: Report, messName: string, currency: string): string {
  const money = (v: number) => formatMoney(v, currency);
  const name = nameIn(report);
  return [
    `${messName}: ${title(report)}`,
    `Meal cost ${money(report.mealTotal + report.broughtForward)} / ${formatUnits(report.totalUnits)} meals = ${money(report.rate)} per meal`,
    `Common cost ${money(report.commonTotal)}`,
    "",
    ...report.rows.map((r) => {
      const state = r.closing === 0 ? "settled" : r.closing > 0 ? `gets ${money(r.closing)}` : `owes ${money(-r.closing)}`;
      return `${r.name}: ${formatUnits(r.units)} meals (${money(r.mealCost)}), common ${money(r.commonShare)}, spent ${money(r.spent)}, ${state}`;
    }),
    ...(report.transfers.length ? ["", "Who pays whom:"] : []),
    ...report.transfers.map((t) => `${name(t.fromId)} -> ${name(t.toId)}: ${money(t.amount)}`),
  ].join("\n");
}

/** Quoted, and neutralised so a spreadsheet never runs it as a formula. */
function cell(value: string | number): string {
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function summaryCsv(report: Report): string {
  const taka = (v: number) => v / 100;
  const name = nameIn(report);
  const table: (string | number)[][] = [
    ["Calculation", title(report)],
    ["Meal cost", taka(report.mealTotal)],
    ...(report.broughtForward ? [["Bazar brought forward", taka(report.broughtForward)]] : []),
    ["Total meals", report.totalUnits / 100],
    ["Meal rate", taka(Math.round(report.rate))],
    ["Common cost", taka(report.commonTotal)],
    [],
    ["Member", "Plates", "Meals", "Meal cost", "Common share", "Spent", "Paid to others", "Received", "Carried over", "Balance"],
    ...report.rows.map((r) => [
      r.name,
      r.plates,
      r.units / 100,
      taka(r.mealCost),
      taka(r.commonShare),
      taka(r.spent),
      taka(r.paidOut),
      taka(r.received),
      taka(r.opening),
      taka(r.closing),
    ]),
    [],
    ["Date", "Type", "Paid by", "Description", "Amount"],
    ...[...report.expenses].reverse().map((e) => [e.date, e.category, name(e.payerId), e.description, taka(e.amount)]),
  ];
  // The byte-order mark makes Excel read names in Bangla correctly.
  return "\uFEFF" + table.map((row) => row.map(cell).join(",")).join("\r\n");
}
