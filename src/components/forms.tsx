"use client";

import { useState } from "react";
import type { SlotKey } from "@/lib/meals";
import { addDays } from "@/lib/time";
import {
  addExpenseAction,
  addGuestAction,
  addPaymentAction,
  announceAction,
  announceMaidAction,
  fileComplaintAction,
  requestChangeAction,
  updateExpenseAction,
} from "@/server/actions";
import { Chip, Field, useAction } from "./ui";

export type SlotOption = { key: SlotKey; label: string };
export type MemberOption = { id: string; name: string; left: boolean; joined: string; leftOn: string | null };

/** Records may be dated a little before the first meal day (see checkDate on the server). */
const earliestDate = (startDate: string, today: string) => addDays(startDate < today ? startDate : today, -31);

function Submit({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <button className="btn btn-primary w-full py-3" disabled={pending}>
      {pending ? "Saving…" : children}
    </button>
  );
}

function SlotSelect({ slots, value, onChange }: { slots: SlotOption[]; value: SlotKey; onChange: (v: SlotKey) => void }) {
  return (
    <Field label="Meal">
      <select className="input" value={value} onChange={(e) => onChange(e.target.value as SlotKey)}>
        {slots.map((s) => (
          <option key={s.key} value={s.key}>
            {s.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function GuestForm({ date, slot, slots, today, onDone }: { date: string; slot?: SlotKey; slots: SlotOption[]; today: string; onDone: () => void }) {
  const { run, pending } = useAction();
  const [form, setForm] = useState({ date, slot: slot ?? slots.at(-1)!.key, count: 1, note: "" });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addGuestAction(form), {
          success: (d) => ((d as { status: string }).status === "pending" ? "Sent for approval (cutoff passed)" : "Guest meal added"),
          onDone,
        });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date">
          <input className="input" type="date" required min={addDays(today, -1)} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
        <SlotSelect slots={slots} value={form.slot} onChange={(s) => setForm({ ...form, slot: s })} />
      </div>
      <Field label="How many guests?" hint="Guest meals are added to your account.">
        <input className="input" type="number" min={1} max={20} required value={form.count} onChange={(e) => setForm({ ...form, count: Number(e.target.value) })} />
      </Field>
      <Field label="Note (optional)">
        <input className="input" maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </Field>
      <Submit pending={pending}>Add guest meal</Submit>
    </form>
  );
}

export function MaidForm({ today, slots, canCancel, onDone }: { today: string; slots: SlotOption[]; canCancel: boolean; onDone: () => void }) {
  const { run, pending } = useAction();
  const [date, setDate] = useState(today);
  const [chosen, setChosen] = useState<SlotKey[]>(slots.map((s) => s.key));
  const [cancelMeals, setCancelMeals] = useState(false);
  const [note, setNote] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => announceMaidAction({ date, slots: chosen, cancelMeals, note }), { success: "Everyone has been told", onDone });
      }}
    >
      <Field label="Which day?">
        <input className="input" type="date" required min={today} max={addDays(today, 14)} value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      {canCancel ? (
        <label className="flex cursor-pointer items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 size-4 accent-emerald-700" checked={cancelMeals} onChange={(e) => setCancelMeals(e.target.checked)} />
          <span>
            <b>Nothing will be cooked</b>
            <span className="muted block text-xs">The chosen meals are cancelled and not counted for anyone.</span>
          </span>
        </label>
      ) : (
        <p className="muted text-xs">Only an admin or that day's market person can cancel meals. This sends a notice to everyone.</p>
      )}
      {cancelMeals && (
        <div className="flex flex-wrap gap-2">
          {slots.map((s) => (
            <Chip key={s.key} active={chosen.includes(s.key)} onClick={() => setChosen(chosen.includes(s.key) ? chosen.filter((x) => x !== s.key) : [...chosen, s.key])}>
              {s.label}
            </Chip>
          ))}
        </div>
      )}
      <Field label="Message (optional)">
        <input className="input" maxLength={300} value={note} placeholder="e.g. We will order from outside" onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Submit pending={pending}>Notify everyone</Submit>
    </form>
  );
}

export function AnnounceForm({ onDone }: { onDone: () => void }) {
  const { run, pending } = useAction();
  const [form, setForm] = useState({ title: "", body: "" });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => announceAction(form), { success: "Sent to everyone", onDone });
      }}
    >
      <Field label="Title">
        <input className="input" required maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
      </Field>
      <Field label="Details (optional)">
        <textarea className="input" rows={3} maxLength={300} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
      </Field>
      <Submit pending={pending}>Send to everyone</Submit>
    </form>
  );
}

export function RequestForm({ date, slot, slots, wantEat, onDone }: { date: string; slot?: SlotKey; slots: SlotOption[]; wantEat?: boolean; onDone: () => void }) {
  const { run, pending } = useAction();
  const [form, setForm] = useState({ date, slot: slot ?? slots[0].key, wantEat: wantEat ?? true, reason: "" });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => requestChangeAction(form), { success: "Request sent", onDone });
      }}
    >
      <p className="muted">The cutoff has passed, so the market person or an admin has to agree (the food may already be cooking).</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date">
          <input className="input" type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
        <SlotSelect slots={slots} value={form.slot} onChange={(s) => setForm({ ...form, slot: s })} />
      </div>
      <Field label="I want this meal">
        <select className="input" value={form.wantEat ? "on" : "off"} onChange={(e) => setForm({ ...form, wantEat: e.target.value === "on" })}>
          <option value="on">ON (I will eat)</option>
          <option value="off">OFF (I will not eat)</option>
        </select>
      </Field>
      <Field label="Reason (optional)">
        <input className="input" maxLength={300} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
      </Field>
      <Submit pending={pending}>Send request</Submit>
    </form>
  );
}

export function ComplaintForm({ date, slot, slots, today, onDone }: { date: string; slot?: SlotKey; slots: SlotOption[]; today: string; onDone: () => void }) {
  const { run, pending } = useAction();
  const [form, setForm] = useState({ date, slot: slot ?? slots[0].key, message: "" });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => fileComplaintAction(form), { success: "Complaint sent to the admin", onDone });
      }}
    >
      <p className="muted">Did not get your meal? If the admin agrees, it will not be counted.</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date">
          <input className="input" type="date" required min={addDays(today, -7)} max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
        <SlotSelect slots={slots} value={form.slot} onChange={(s) => setForm({ ...form, slot: s })} />
      </div>
      <Field label="What happened?">
        <textarea className="input" rows={3} required minLength={3} maxLength={300} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
      </Field>
      <Submit pending={pending}>Send complaint</Submit>
    </form>
  );
}

export type ExpenseDraft = {
  id: string;
  date: string;
  amount: number;
  category: "meal" | "common";
  description: string;
  splitIds: string[] | null;
};

export function ExpenseForm({
  members,
  meId,
  isAdmin,
  today,
  startDate,
  currency,
  expense,
  defaultDate,
  onDone,
}: {
  members: MemberOption[];
  meId: string;
  isAdmin: boolean;
  today: string;
  startDate: string;
  currency: string;
  expense?: ExpenseDraft;
  defaultDate?: string;
  onDone: () => void;
}) {
  const { run, pending } = useAction();
  const payers = members.filter((m) => !m.left);
  const [form, setForm] = useState({
    date: expense?.date ?? defaultDate ?? today,
    amount: expense ? String(expense.amount / 100) : "",
    category: expense?.category ?? ("meal" as "meal" | "common"),
    description: expense?.description ?? "",
    payerId: meId,
  });
  // null = everyone who is in the mess on the chosen date (decided by the server)
  const [split, setSplit] = useState<string[] | null>(expense?.splitIds ?? null);
  // The same rule as the server, so what is ticked here is what gets charged.
  const on = form.date < startDate ? startDate : form.date;
  const there = members.filter((m) => m.joined <= on && (!m.leftOn || on <= m.leftOn));
  const sharers = split ?? there.map((m) => m.id);
  const options = members.filter((m) => there.includes(m) || sharers.includes(m.id));

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const base = {
          date: form.date,
          amount: form.amount,
          category: form.category,
          description: form.description,
          splitIds: form.category === "common" ? split : null,
        };
        run(() => (expense ? updateExpenseAction({ ...base, id: expense.id }) : addExpenseAction({ ...base, payerId: form.payerId })), {
          success: "Expense saved",
          onDone,
        });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            ["meal", "Meal (bazar)", "Counts in the meal rate"],
            ["common", "Common cost", "Shared equally"],
          ] as const
        ).map(([value, title, hint]) => (
          <button
            key={value}
            type="button"
            aria-pressed={form.category === value}
            onClick={() => setForm({ ...form, category: value })}
            className={`cursor-pointer rounded-xl border-2 p-3 text-left transition-colors ${form.category === value ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950" : "border-stone-200 dark:border-stone-800"}`}
          >
            <span className="block text-sm font-bold">{title}</span>
            <span className="muted block text-xs">{hint}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label={`Amount (${currency})`}>
          <input className="input" inputMode="decimal" required placeholder="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        </Field>
        <Field label="Date">
          <input className="input" type="date" required min={earliestDate(startDate, today)} max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
      </div>
      <Field label="What did you buy?">
        <input className="input" required maxLength={160} placeholder={form.category === "meal" ? "Rice, chicken, vegetables" : "Washing soap"} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </Field>
      {isAdmin && !expense && (
        <Field label="Paid by">
          <select className="input" value={form.payerId} onChange={(e) => setForm({ ...form, payerId: e.target.value })}>
            {payers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.id === meId ? " (you)" : ""}
              </option>
            ))}
          </select>
        </Field>
      )}
      {form.category === "common" && (
        <div>
          <span className="label">Shared by {sharers.length}</span>
          <div className="flex flex-wrap gap-2">
            {options.map((m) => (
              <Chip
                key={m.id}
                active={sharers.includes(m.id)}
                onClick={() => {
                  const next = sharers.includes(m.id) ? sharers.filter((x) => x !== m.id) : [...sharers, m.id];
                  if (next.length) setSplit(next);
                }}
              >
                {m.name}
              </Chip>
            ))}
          </div>
        </div>
      )}
      <Submit pending={pending}>{expense ? "Save changes" : "Add expense"}</Submit>
    </form>
  );
}

export function PaymentForm({
  members,
  meId,
  isAdmin,
  today,
  startDate,
  currency,
  preset,
  onDone,
}: {
  members: MemberOption[];
  meId: string;
  isAdmin: boolean;
  today: string;
  startDate: string;
  currency: string;
  preset?: { fromId: string; toId: string; amount: number };
  onDone: () => void;
}) {
  const { run, pending } = useAction();
  const [form, setForm] = useState({
    fromId: preset?.fromId ?? members.find((m) => m.id !== meId)?.id ?? "",
    toId: preset?.toId ?? meId,
    amount: preset ? String(preset.amount / 100) : "",
    date: today,
    note: "",
  });
  const options = members.map((m) => (
    <option key={m.id} value={m.id}>
      {m.name}
      {m.id === meId ? " (you)" : ""}
    </option>
  ));
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addPaymentAction(form), { success: "Payment recorded", onDone });
      }}
    >
      <p className="muted">Record money that changed hands: an advance, or settling a balance.</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Who paid">
          <select className="input" value={form.fromId} onChange={(e) => setForm({ ...form, fromId: e.target.value })}>
            {options}
          </select>
        </Field>
        <Field label="Who received">
          <select className="input" value={form.toId} disabled={!isAdmin} onChange={(e) => setForm({ ...form, toId: e.target.value })}>
            {options}
          </select>
        </Field>
        <Field label={`Amount (${currency})`}>
          <input className="input" inputMode="decimal" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        </Field>
        <Field label="Date">
          <input className="input" type="date" required min={earliestDate(startDate, today)} max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
      </div>
      <Field label="Note (optional)">
        <input className="input" maxLength={300} placeholder="bKash, cash…" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </Field>
      <Submit pending={pending}>Save payment</Submit>
    </form>
  );
}
