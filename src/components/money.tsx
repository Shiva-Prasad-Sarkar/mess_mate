"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatMoney } from "@/lib/money";
import { addDays, formatDay } from "@/lib/time";
import { deleteExpenseAction, deletePaymentAction, setPeriodClosedAction } from "@/server/actions";
import { ExpenseForm, PaymentForm, type ExpenseDraft, type MemberOption } from "./forms";
import { Icon } from "./Icon";
import { ConfirmButton, Field, ModalButton, useAction, useToast } from "./ui";

export type MoneyContext = {
  members: MemberOption[];
  meId: string;
  isAdmin: boolean;
  today: string;
  startDate: string;
  currency: string;
  active: boolean;
};

export function MoneyButtons({ context, expenseDate }: { context: MoneyContext; expenseDate: string }) {
  if (!context.active) return null;
  return (
    <div className="grid grid-cols-2 gap-2">
      <ModalButton
        title="Add an expense"
        className="btn btn-primary"
        label={
          <>
            <Icon name="plus" className="size-5" />
            Add expense
          </>
        }
      >
        {(close) => <ExpenseForm {...context} defaultDate={expenseDate} onDone={close} />}
      </ModalButton>
      <ModalButton
        title="Record a payment"
        label={
          <>
            <Icon name="plus" className="size-5" />
            Add payment
          </>
        }
      >
        {(close) => <PaymentForm {...context} onDone={close} />}
      </ModalButton>
    </div>
  );
}

/** Opens the calendar for a calculation on any date, or for the days between two dates. */
export function ChooseDates({ startDate, today, from }: { startDate: string; today: string; from: string }) {
  return (
    <ModalButton
      title="Calculate for any date"
      className="btn btn-soft btn-sm w-full"
      label={
        <>
          <Icon name="calendar" className="size-4" />
          Choose dates
        </>
      }
    >
      {(close) => <DatesForm startDate={startDate} today={today} from={from} onDone={close} />}
    </ModalButton>
  );
}

function DatesForm({ startDate, today, from, onDone }: { startDate: string; today: string; from: string; onDone: () => void }) {
  const router = useRouter();
  const [upTo, setUpTo] = useState(today);
  const [range, setRange] = useState({ from: from < today ? from : today, to: today });
  const show = (query: string) => (e: React.FormEvent) => {
    e.preventDefault();
    onDone();
    router.push(`/money?${query}`);
  };
  return (
    <div className="space-y-5">
      <form className="space-y-3" onSubmit={show(`to=${upTo}`)}>
        <Field label="Everything up to this date" hint="Meals, expenses and payments until that day, with earlier balances.">
          <input className="input" type="date" required min={startDate} max={today} value={upTo} onChange={(e) => setUpTo(e.target.value)} />
        </Field>
        <button className="btn btn-primary w-full">Show calculation</button>
      </form>
      <form className="space-y-3 border-t border-stone-200 pt-4 dark:border-stone-800" onSubmit={show(`from=${range.from}&to=${range.to}`)}>
        <p className="font-bold">Or only between two dates</p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="From">
            <input className="input" type="date" required min={addDays(startDate, -31)} max={today} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </Field>
          <Field label="To">
            <input className="input" type="date" required min={addDays(startDate, -31)} max={today} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </Field>
        </div>
        <p className="muted text-xs">What those days cost on their own. Earlier balances and payments are left out.</p>
        <button className="btn btn-soft w-full">Show these days</button>
      </form>
    </div>
  );
}

export function TransferRow({
  context,
  fromId,
  toId,
  amount,
  recordable,
}: {
  context: MoneyContext;
  fromId: string;
  toId: string;
  amount: number;
  recordable: boolean;
}) {
  const name = (id: string) => (id === context.meId ? "You" : (context.members.find((m) => m.id === id)?.name ?? "?"));
  const canRecord = recordable && context.active && (context.isAdmin || toId === context.meId);
  return (
    <li className="row py-2">
      <span>
        <b>{name(fromId)}</b> {fromId === context.meId ? "pay" : "pays"} <b>{toId === context.meId ? "you" : name(toId)}</b>{" "}
        <b className="text-emerald-700 dark:text-emerald-400">{formatMoney(amount, context.currency)}</b>
      </span>
      {canRecord && (
        <ModalButton title="Record this payment" label="Mark paid" className="btn btn-soft btn-sm shrink-0">
          {(close) => <PaymentForm {...context} preset={{ fromId, toId, amount }} onDone={close} />}
        </ModalButton>
      )}
    </li>
  );
}

export function ExpenseRow({
  context,
  expense,
  payer,
  canEdit,
}: {
  context: MoneyContext;
  expense: ExpenseDraft & { payerId: string };
  payer: string;
  canEdit: boolean;
}) {
  const { run, pending } = useAction();
  const sharers = expense.splitIds
    ?.map((id) => context.members.find((m) => m.id === id)?.name)
    .filter(Boolean)
    .join(", ");
  return (
    <li className="py-3">
      <div className="row items-start">
        <div className="min-w-0">
          <p className="font-semibold break-words">{expense.description}</p>
          <p className="muted text-xs">
            {formatDay(expense.date)} · paid by {payer}
          </p>
          {expense.category === "common" && sharers && <p className="muted text-xs">Shared by {sharers}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="font-extrabold">{formatMoney(expense.amount, context.currency)}</p>
          <span className={`badge ${expense.category === "meal" ? "badge-green" : "badge-amber"}`}>
            {expense.category === "meal" ? "Meal" : "Common"}
          </span>
        </div>
      </div>
      {canEdit && (
        <div className="mt-2 flex gap-2">
          <ModalButton title="Edit expense" label="Edit" className="btn btn-soft btn-sm">
            {(close) => <ExpenseForm {...context} expense={expense} onDone={close} />}
          </ModalButton>
          <ConfirmButton disabled={pending} onConfirm={() => run(() => deleteExpenseAction({ id: expense.id }), { success: "Expense deleted" })}>
            Delete
          </ConfirmButton>
        </div>
      )}
    </li>
  );
}

export function PaymentDelete({ id }: { id: string }) {
  const { run, pending } = useAction();
  return (
    <ConfirmButton disabled={pending} onConfirm={() => run(() => deletePaymentAction({ id }), { success: "Payment removed" })}>
      Remove
    </ConfirmButton>
  );
}

export function ShareSummary({ text }: { text: string }) {
  const toast = useToast();
  return (
    <button
      type="button"
      className="btn btn-soft"
      onClick={async () => {
        try {
          if (navigator.share) await navigator.share({ text });
          else {
            await navigator.clipboard.writeText(text);
            toast("Summary copied. Paste it in your group chat.");
          }
        } catch {
          // The user closed the share sheet.
        }
      }}
    >
      <Icon name="share" className="size-5" />
      Share
    </button>
  );
}

/** Closing locks a finished period: nothing dated in it, or earlier, can be changed. */
export function ClosePeriod({ end, closed }: { end: string; closed: boolean }) {
  const { run, pending } = useAction();
  return (
    <ConfirmButton
      className="btn btn-soft w-full"
      disabled={pending}
      onConfirm={() => run(() => setPeriodClosedAction({ end, closed: !closed }), { success: closed ? "Reopened" : "Closed. Nothing in it can be changed now." })}
    >
      <Icon name="lock" className="size-5" />
      {closed ? "Reopen these accounts" : "Close these accounts (no more edits)"}
    </ConfirmButton>
  );
}
