import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import {
  ChooseDates,
  ClosePeriod,
  ExpenseRow,
  MoneyButtons,
  PaymentDelete,
  ShareSummary,
  TransferRow,
  type MoneyContext,
} from "@/components/money";
import { LinkIcon, LinkText } from "@/components/ui";
import { formatUnits } from "@/lib/meals";
import { formatMoney } from "@/lib/money";
import { daysBetween, formatDate, formatDay, formatRange, isDate } from "@/lib/time";
import { isActive, isAdmin, listMembers } from "@/server/ctx";
import { getReport } from "@/server/services/money";
import { inCurrentMess } from "@/server/session";
import { summaryText } from "@/server/summary";

export const metadata: Metadata = { title: "Money" };

const TABS = [
  ["summary", "Accounts"],
  ["expenses", "Expenses"],
  ["payments", "Payments"],
] as const;

export default async function MoneyPage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string; to?: string; from?: string; tab?: string }>;
}) {
  const params = await searchParams;
  const view = await inCurrentMess(async (ctx) => {
    const report = await getReport(ctx, { period: params.p, to: params.to, from: params.from });
    const context: MoneyContext = {
      members: (await listMembers(ctx)).map((m) => ({ id: m.id, name: m.name, left: !!m.leftDate, joined: m.joinedDate, leftOn: m.leftDate })),
      meId: ctx.me.id,
      isAdmin: isAdmin(ctx),
      today: ctx.now.date,
      startDate: ctx.mess.startDate,
      currency: ctx.mess.currency,
      active: isActive(ctx),
    };
    return { report, context, messName: ctx.mess.name, closedThrough: ctx.mess.closedThrough };
  });

  const { report, context, closedThrough } = view;
  const tab = TABS.find(([key]) => key === params.tab)?.[0] ?? "summary";
  const money = (v: number) => formatMoney(v, context.currency);
  const signed = (v: number) => `${v > 0 ? "+" : ""}${money(v)}`;
  const name = (id: string) => context.members.find((m) => m.id === id)?.name ?? "?";
  const open = (date: string) => !closedThrough || date > closedThrough;

  const range = report.mode === "range";
  const asOf = !range && !!params.to && isDate(params.to);
  const past = !range && !report.live;
  // The part of the address that says what is being calculated; it is kept when switching tabs.
  const query = range ? `from=${report.from}&to=${report.to}` : asOf ? `to=${report.to}` : `p=${report.period.start}`;

  const daysLeft = daysBetween(report.today, report.period.end);
  const status = report.closed
    ? "Closed"
    : report.finished
      ? "Finished"
      : report.today < report.period.start
        ? `Counting starts ${formatDate(report.period.start)}`
        : daysLeft === 0
          ? "Final calculation today"
          : `Final calculation ${formatDay(report.period.end)} · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`;

  const mine = report.rows.find((r) => r.memberId === context.meId);
  // For a past calculation, what has been paid since is taken off.
  const due = mine?.due ?? 0;

  const arrow = (start: string | undefined, icon: "left" | "right", label: string) =>
    start ? (
      <Link href={`/money?p=${start}&tab=${tab}`} aria-label={label} className="btn btn-soft btn-icon">
        <LinkIcon name={icon} />
      </Link>
    ) : (
      <span className="size-10 shrink-0" />
    );

  return (
    <>
      {range || asOf ? (
        <div className="text-center">
          <h1 className="text-lg font-extrabold">{formatRange(report.from, report.to)}</h1>
          <p className="muted text-xs">{range ? "Only these days" : `Everything up to ${formatDate(report.to)}`}</p>
        </div>
      ) : (
        <div className="row">
          {arrow(report.previous, "left", "Previous period")}
          <div className="text-center">
            <h1 className="text-lg font-extrabold">{formatRange(report.period.start, report.period.end)}</h1>
            <p className="muted flex items-center justify-center gap-1 text-xs">
              {report.closed && <Icon name="lock" className="size-3.5" />}
              {status}
            </p>
          </div>
          {arrow(report.next, "right", "Next period")}
        </div>
      )}
      {/* Kept in one place on every view, so it is not rebuilt (and its pop-up lost) while the page changes. */}
      <div className="flex gap-2">
        {(range || asOf) && (
          <Link href={`/money?tab=${tab}`} className="btn btn-soft btn-sm flex-1">
            <LinkText>Back to current</LinkText>
          </Link>
        )}
        {context.today >= context.startDate && (
          <div className="flex-1">
            <ChooseDates startDate={context.startDate} today={context.today} from={report.period.start} />
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-stone-200 p-1 dark:bg-stone-800">
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={`/money?${query}&tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
            className={`rounded-lg py-2 text-center text-sm font-bold transition-colors ${tab === key ? "bg-white shadow-xs dark:bg-stone-900" : "muted"}`}
          >
            <LinkText>{label}</LinkText>
          </Link>
        ))}
      </div>

      <MoneyButtons context={context} expenseDate={past && !asOf && !report.closed ? report.to : context.today} />

      {tab === "summary" && (
        <>
          <section className="grid grid-cols-2 gap-2">
            {[
              ["Meal rate", money(report.rate)],
              ["Total meals", formatUnits(report.totalUnits)],
              ["Meal cost (bazar)", money(report.mealTotal + report.broughtForward)],
              ["Common cost", money(report.commonTotal)],
            ].map(([label, value]) => (
              <div key={label} className="card !p-3">
                <p className="muted text-xs">{label}</p>
                <p className="text-xl font-extrabold">{value}</p>
              </div>
            ))}
          </section>

          {report.broughtForward > 0 && (
            <p className="notice">
              Meal cost includes {money(report.broughtForward)} of bazar from before, which had no meals to be charged to then.
            </p>
          )}
          {report.unshared > 0 && (
            <p className="notice">
              {range
                ? `No meal was counted in these days, so ${money(report.unshared)} of bazar is not shared out.`
                : report.finished && !asOf
                  ? `No meal was counted, so ${money(report.unshared)} of bazar moves to the next period.`
                  : `${money(report.unshared)} of bazar is not shared out yet, because no meal has been counted.`}
            </p>
          )}

          {mine && (
            <section className={`card text-center ${due < 0 ? "border-rose-300 dark:border-rose-900" : "border-emerald-300 dark:border-emerald-900"}`}>
              <p className="muted">{due < 0 ? "You need to pay" : due > 0 ? "You will get" : "You are settled"}</p>
              <p className={`text-3xl font-extrabold ${due < 0 ? "text-rose-600" : "text-emerald-700 dark:text-emerald-400"}`}>{money(Math.abs(due))}</p>
              {due !== mine.closing && <p className="muted text-xs">The balance was {signed(mine.closing)}. Payments made since are taken off.</p>}
              {range && <p className="muted text-xs">For these days only.</p>}
            </section>
          )}

          <section className="card">
            <h2 className="card-title">Everyone</h2>
            {past && report.paidSince.length > 0 && <p className="muted text-xs">Balances as they stood on {formatDate(report.to)}.</p>}
            <ul className="list">
              {report.rows.map((r) => (
                <li key={r.memberId}>
                  <details className="group py-2">
                    <summary className="row cursor-pointer list-none">
                      <span className="min-w-0">
                        <span className="block font-bold">
                          {r.name}
                          {r.memberId === context.meId && <span className="muted font-normal"> (you)</span>}
                          {r.left && <span className="badge badge-gray ml-1">left</span>}
                        </span>
                        <span className="muted text-xs">
                          {formatUnits(r.units)} meal{r.units === 100 ? "" : "s"} · spent {money(r.spent)}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <span className={`font-extrabold ${r.closing < 0 ? "text-rose-600" : "text-emerald-700 dark:text-emerald-400"}`}>{signed(r.closing)}</span>
                        <Icon name="down" className="size-4 text-stone-400 transition-transform group-open:rotate-180" />
                      </span>
                    </summary>
                    <dl className="animate-enter mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 rounded-xl bg-stone-100 p-3 text-sm dark:bg-stone-800">
                      {[
                        ["Plates eaten", String(r.plates)],
                        [`Meal cost (${formatUnits(r.units)} of ${formatUnits(report.totalUnits)} meals)`, `- ${money(r.mealCost)}`],
                        ["Share of common cost", `- ${money(r.commonShare)}`],
                        ["Spent on the mess", `+ ${money(r.spent)}`],
                        ...(range
                          ? []
                          : [
                              ["Paid to members", `+ ${money(r.paidOut)}`],
                              ["Received from members", `- ${money(r.received)}`],
                              ["From earlier periods", money(r.opening)],
                            ]),
                        ["Balance", signed(r.closing)],
                      ].map(([k, v]) => (
                        <div key={k} className="contents">
                          <dt className="muted">{k}</dt>
                          <dd className="text-right font-semibold">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                </li>
              ))}
            </ul>
          </section>

          {report.transfers.length > 0 && (
            <section className="card">
              <h2 className="card-title">Who pays whom</h2>
              <p className="muted text-xs">
                {range
                  ? "For these days only. Earlier balances and payments are not included."
                  : report.live
                    ? "As of today. It changes until the final calculation."
                    : report.paidSince.length > 0
                      ? "What is still left after the payments made since."
                      : "To settle up."}
              </p>
              <ul className="list">
                {report.transfers.map((t) => (
                  <TransferRow key={`${t.fromId}-${t.toId}`} context={context} recordable={!range} {...t} />
                ))}
              </ul>
            </section>
          )}

          {report.paidSince.length > 0 && (
            <section className="card">
              <h2 className="card-title">Paid since</h2>
              <ul className="list text-sm">
                {report.paidSince.map((p) => (
                  <li key={p.id} className="py-2">
                    <b>{name(p.fromId)}</b> paid <b>{name(p.toId)}</b> <b>{money(p.amount)}</b> <span className="muted">· {formatDay(p.date)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="grid grid-cols-2 gap-2">
            <ShareSummary text={summaryText(report, view.messName, context.currency)} />
            <a href={`/api/export?${query}`} className="btn btn-soft" download>
              <Icon name="download" className="size-5" />
              Excel (CSV)
            </a>
          </div>
          {context.isAdmin && !range && !asOf && report.finished && <ClosePeriod end={report.period.end} closed={report.closed} />}

          {report.history.length > 0 && (
            <section className="card">
              <h2 className="card-title">Past calculations</h2>
              <ul className="list">
                {report.history.map((h) => (
                  <li key={h.start}>
                    <Link href={`/money?p=${h.start}`} className="row py-3">
                      <span className="min-w-0">
                        <span className="flex items-center gap-1 font-bold">
                          {formatRange(h.start, h.end)}
                          {h.closed && <Icon name="lock" className="size-3.5 text-stone-400" />}
                        </span>
                        <span className="muted text-xs">
                          {money(h.rate)} per meal · your balance {signed(h.myClosing)}
                        </span>
                      </span>
                      <LinkIcon name="right" className="size-4 text-stone-400" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {tab === "expenses" && (
        <section className="card">
          <h2 className="card-title">Expenses ({report.expenses.length})</h2>
          <ul className="list">
            {report.expenses.map((e) => (
              <ExpenseRow
                key={e.id}
                context={context}
                payer={name(e.payerId)}
                canEdit={context.active && open(e.date) && (context.isAdmin || e.payerId === context.meId || e.createdBy === context.meId)}
                expense={{
                  id: e.id,
                  payerId: e.payerId,
                  date: e.date,
                  amount: e.amount,
                  category: e.category,
                  description: e.description,
                  splitIds: e.splitIds,
                }}
              />
            ))}
          </ul>
          {report.expenses.length === 0 && <p className="muted mt-2">Nothing bought in these dates.</p>}
        </section>
      )}

      {tab === "payments" && (
        <section className="card">
          <h2 className="card-title">Payments between members</h2>
          <ul className="list">
            {report.payments.map((p) => (
              <li key={p.id} className="row py-3">
                <div>
                  <p>
                    <b>{name(p.fromId)}</b> paid <b>{name(p.toId)}</b> <b>{money(p.amount)}</b>
                  </p>
                  <p className="muted text-xs">
                    {formatDay(p.date)}
                    {p.note ? ` · ${p.note}` : ""}
                  </p>
                </div>
                {context.active && open(p.date) && (context.isAdmin || p.createdBy === context.meId) && <PaymentDelete id={p.id} />}
              </li>
            ))}
          </ul>
          {report.payments.length === 0 && <p className="muted mt-2">No payments recorded in these dates.</p>}
        </section>
      )}
    </>
  );
}
