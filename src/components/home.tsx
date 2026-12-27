"use client";

import { useOptimistic, useState } from "react";
import type { SlotKey } from "@/lib/meals";
import {
  cancelGuestAction,
  correctMealAction,
  requestMenuAction,
  setDateDutyAction,
  setDayMenuAction,
  setMealsAction,
  setSlotCancelledAction,
} from "@/server/actions";
import {
  AnnounceForm,
  ComplaintForm,
  ExpenseForm,
  GuestForm,
  MaidForm,
  RequestForm,
  type MemberOption,
  type SlotOption,
} from "./forms";
import { Icon, type IconName } from "./Icon";
import { ConfirmButton, Field, Modal, ModalButton, Toggle, useAction, useToast } from "./ui";

export type MyMeal = {
  slot: SlotKey;
  label: string;
  food: string;
  units: string;
  closes: string;
  locked: boolean;
  cancelled: boolean;
  note: string | null;
  counted: boolean;
  eat: boolean;
  waived: boolean;
  guests: { id: string; count: number; status: "approved" | "pending"; canCancel: boolean }[];
  pendingWant: boolean | null;
  canRequest: boolean;
  canComplain: boolean;
  openComplaint: boolean;
};

export function MyMeals({ date, today, slots, meals }: { date: string; today: string; slots: SlotOption[]; meals: MyMeal[] }) {
  const { run, pending } = useAction();
  const toast = useToast();
  const [dialog, setDialog] = useState<{ kind: "request" | "complaint"; slot: SlotKey; want?: boolean } | null>(null);
  const close = () => setDialog(null);
  // The switch moves the moment it is touched; the server's answer follows.
  const [shown, flip] = useOptimistic(meals, (list, change: { slot: SlotKey; eat: boolean }) =>
    list.map((m) => (m.slot === change.slot ? { ...m, eat: change.eat } : m)),
  );
  const setMeal = (meal: MyMeal, eat: boolean) =>
    run(() => setMealsAction({ dates: [date], slots: [meal.slot], eat }), {
      optimistic: () => flip({ slot: meal.slot, eat }),
      onDone: ({ changed }) =>
        changed
          ? toast(`${meal.label} turned ${eat ? "ON" : "OFF"}`)
          : toast(`Too late: ${meal.label.toLowerCase()} is already locked. You can ask for a late change.`, true),
    });

  return (
    <section className="card">
      <h2 className="card-title">Your meals</h2>
      <ul className="list">
        {shown.map((m) => (
          <li key={m.slot} className="py-3 last:pb-0">
            <div className="row">
              <div className="min-w-0">
                <p className="font-bold">
                  {m.label} <span className="badge badge-gray ml-1">{m.units} meal</span>
                </p>
                <p className="truncate text-sm">{m.food || <span className="muted">Menu not set</span>}</p>
                <p className="muted text-xs">{m.cancelled ? (m.note ?? "Cancelled") : m.closes}</p>
              </div>
              {m.cancelled ? (
                <span className="badge badge-red">Not cooked</span>
              ) : !m.counted ? (
                <span className="badge badge-gray">Not counted</span>
              ) : m.locked ? (
                <span className={`badge py-1 ${m.waived ? "badge-amber" : m.eat ? "badge-green" : "badge-gray"}`}>
                  <Icon name="lock" className="size-3" />
                  {m.waived ? "Waived" : m.eat ? "ON" : "OFF"}
                </span>
              ) : (
                <div className="flex items-center gap-2">
                  <span className={`w-7 text-right text-xs font-bold ${m.eat ? "text-emerald-700 dark:text-emerald-400" : "text-stone-400"}`}>{m.eat ? "ON" : "OFF"}</span>
                  <Toggle label={`${m.label} on or off`} checked={m.eat} onChange={(eat) => setMeal(m, eat)} />
                </div>
              )}
            </div>

            {m.guests.map((g) => (
              <div key={g.id} className="row mt-2 text-sm">
                <span>
                  +{g.count} guest{g.count > 1 ? "s" : ""}{" "}
                  {g.status === "pending" && <span className="badge badge-amber">waiting for approval</span>}
                </span>
                {g.canCancel && (
                  <ConfirmButton disabled={pending} onConfirm={() => run(() => cancelGuestAction({ id: g.id }), { success: "Guest meal cancelled" })}>
                    Cancel
                  </ConfirmButton>
                )}
              </div>
            ))}

            <div className="mt-2 flex flex-wrap items-center gap-2 empty:mt-0">
              {m.pendingWant !== null && <span className="badge badge-amber">You asked to turn {m.pendingWant ? "ON" : "OFF"} · waiting</span>}
              {m.canRequest && (
                <button type="button" className="btn btn-soft btn-sm" onClick={() => setDialog({ kind: "request", slot: m.slot, want: !m.eat })}>
                  Ask to turn {m.eat ? "OFF" : "ON"}
                </button>
              )}
              {m.openComplaint && <span className="badge badge-amber">Complaint waiting</span>}
              {m.canComplain && (
                <button type="button" className="btn btn-soft btn-sm" onClick={() => setDialog({ kind: "complaint", slot: m.slot })}>
                  I did not get it
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {meals.length === 0 && <p className="muted mt-2">No meals are counted on this day.</p>}

      {dialog?.kind === "request" && (
        <Modal title="Ask for a late change" onClose={close}>
          <RequestForm date={date} slot={dialog.slot} wantEat={dialog.want} slots={slots} onDone={close} />
        </Modal>
      )}
      {dialog?.kind === "complaint" && (
        <Modal title="Meal not received" onClose={close}>
          <ComplaintForm date={date} slot={dialog.slot} slots={slots} today={today} onDone={close} />
        </Modal>
      )}
    </section>
  );
}

export function QuickActions({
  date,
  today,
  slots,
  members,
  meId,
  isAdmin,
  currency,
  startDate,
  canCancel,
}: {
  date: string;
  today: string;
  slots: SlotOption[];
  members: MemberOption[];
  meId: string;
  isAdmin: boolean;
  currency: string;
  startDate: string;
  canCancel: boolean;
}) {
  const tile =
    "card flex cursor-pointer flex-col items-center justify-center gap-1.5 !px-1 !py-3 text-center font-semibold transition-transform active:scale-[.97]";
  const face = (icon: IconName, text: string) => (
    <>
      <Icon name={icon} className="size-6 text-emerald-700 dark:text-emerald-400" />
      <span className="text-xs">{text}</span>
    </>
  );
  return (
    <section className="grid grid-cols-4 gap-2">
      <ModalButton title="Add an expense" className={tile} label={face("cart", "Add expense")}>
        {(close) => <ExpenseForm members={members} meId={meId} isAdmin={isAdmin} today={today} startDate={startDate} currency={currency} onDone={close} />}
      </ModalButton>
      <ModalButton title="Guest meal" className={tile} label={face("guest", "Guest meal")}>
        {(close) => <GuestForm date={date < today ? today : date} slots={slots} today={today} onDone={close} />}
      </ModalButton>
      <ModalButton title="Maid not coming" className={tile} label={face("absent", "Maid absent")}>
        {(close) => <MaidForm today={today} slots={slots} canCancel={canCancel} onDone={close} />}
      </ModalButton>
      <ModalButton title="Tell everyone" className={tile} label={face("megaphone", "Announce")}>
        {(close) => <AnnounceForm onDone={close} />}
      </ModalButton>
    </section>
  );
}

export type EatingSlot = {
  slot: SlotKey;
  label: string;
  food: string;
  foodId: string | null;
  units: string;
  cancelled: boolean;
  locked: boolean;
  plates: number;
  people: { id: string; name: string; eat: boolean; waived: boolean; guests: number }[];
};

/** What a member without market duty needs for a change to happen. */
export type AskRule = { needed: number; voters: number; market: string | null };

function MenuChangeForm({
  date,
  slot,
  foods,
  ask,
  onDone,
}: {
  date: string;
  slot: EatingSlot;
  foods: { id: string; name: string; units: string }[];
  ask: AskRule | null;
  onDone: () => void;
}) {
  const { run, pending } = useAction();
  // "" is the unchosen placeholder, "usual" goes back to the weekly routine.
  const [foodId, setFoodId] = useState(ask ? "" : foods.some((f) => f.id === slot.foodId) ? slot.foodId! : "usual");
  const [note, setNote] = useState("");
  const [fresh, setFresh] = useState({ name: "", units: "1" });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const newFood = foodId === "new" ? { name: fresh.name, units: Math.round(Number(fresh.units) * 100) } : null;
        const change = { date, slot: slot.slot, foodId: newFood || foodId === "usual" ? null : foodId, newFood, note };
        if (ask) {
          run(() => requestMenuAction(change), {
            success: (result) => (result === "passed" ? "Menu changed" : "Request sent. Everyone can vote now."),
            onDone,
          });
        } else {
          run(() => setDayMenuAction(change), { success: "Menu updated and everyone notified", onDone });
        }
      }}
    >
      {ask && (
        <p className="muted">
          It changes when {ask.needed} of {ask.voters} members agree (you count as one)
          {ask.market ? `, or when ${ask.market} accepts it` : ""}. Voting ends at this meal's cutoff.
        </p>
      )}
      <Field label={ask ? "I would like" : "Cook instead"}>
        <select className="input" required value={foodId} onChange={(e) => setFoodId(e.target.value)}>
          {ask && (
            <option value="" disabled>
              Choose a dish
            </option>
          )}
          <option value="usual">The usual weekly menu</option>
          {foods
            .filter((f) => !ask || f.id !== slot.foodId)
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.units} meal)
              </option>
            ))}
          <option value="new">+ Something new…</option>
        </select>
      </Field>
      {foodId === "new" && (
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <Field label="Food name">
              <input className="input" required maxLength={40} value={fresh.name} onChange={(e) => setFresh({ ...fresh, name: e.target.value })} />
            </Field>
          </div>
          <Field label="Meal units">
            <input className="input" type="number" step="0.25" min="0" max="10" required value={fresh.units} onChange={(e) => setFresh({ ...fresh, units: e.target.value })} />
          </Field>
        </div>
      )}
      <Field label="Note (optional)">
        <input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <button className="btn btn-primary w-full" disabled={pending}>
        {ask ? "Send request" : "Change menu"}
      </button>
    </form>
  );
}

export function WhoEats({
  date,
  slots,
  foods,
  canCancel,
  isAdmin,
  mayChange,
  ask,
  requested,
  rule,
}: {
  date: string;
  slots: EatingSlot[];
  foods: { id: string; name: string; units: string }[];
  /** Market person of the day, or an admin. */
  canCancel: boolean;
  isAdmin: boolean;
  /** I may change this day's menu directly. */
  mayChange: boolean;
  /** Set when I can only ask for a change. */
  ask: AskRule | null;
  /** Meals that already have an open request. */
  requested: SlotKey[];
  /** One sentence saying who can change this day's menu. */
  rule: string | null;
}) {
  const { run, pending } = useAction();
  const [menuFor, setMenuFor] = useState<EatingSlot | null>(null);
  const [fixing, setFixing] = useState(false);

  return (
    <section className="card">
      <div className="row">
        <h2 className="card-title">Who is eating</h2>
        {isAdmin && slots.some((s) => s.locked && !s.cancelled) && (
          <button type="button" className="btn btn-soft btn-sm" onClick={() => setFixing(!fixing)}>
            {fixing ? "Done" : "Fix locked meals"}
          </button>
        )}
      </div>
      {rule && slots.some((s) => !s.locked) && <p className="muted mt-1 text-xs">{rule}</p>}
      {fixing && <p className="muted mt-1 text-xs">Tap a name on a locked meal to switch it. The member is told.</p>}
      <ul className="list">
        {slots.map((s) => {
          // After the cutoff only an admin can touch a meal, to correct the record.
          const changeable = s.locked ? isAdmin : mayChange;
          const askable = !!ask && !s.locked && !s.cancelled && !requested.includes(s.slot);
          const cancellable = canCancel && (!s.locked || isAdmin);
          return (
            <li key={s.slot} className="space-y-2 py-3 last:pb-0">
              <div className="row">
                <p className="font-bold">
                  {s.label} <span className="muted font-normal">· {s.food || "menu not set"}</span>
                </p>
                <span className={`badge shrink-0 ${s.cancelled ? "badge-red" : "badge-green"}`}>
                  {s.cancelled ? "Cancelled" : `${s.plates} plate${s.plates === 1 ? "" : "s"}`}
                </span>
              </div>
              {!s.cancelled && (
                <div className="flex flex-wrap gap-1.5">
                  {s.people.map((p) => {
                    const on = p.eat && !p.waived;
                    const look = `py-1 ${p.waived ? "badge-amber" : on ? "badge-green" : "badge-gray opacity-70"}`;
                    const text = (
                      <>
                        <Icon name={on ? "check" : "close"} className="size-3" />
                        {p.name}
                        {p.guests ? ` +${p.guests}` : ""}
                        <span className="sr-only">{on ? " eating" : p.waived ? " not counted" : " not eating"}</span>
                      </>
                    );
                    return fixing && s.locked ? (
                      <ConfirmButton
                        key={p.id}
                        className={`badge cursor-pointer px-3 text-xs ring-1 ring-stone-400 ${look}`}
                        confirmLabel={`Turn ${on ? "OFF" : "ON"} ${p.name}?`}
                        disabled={pending}
                        onConfirm={() => run(() => correctMealAction({ memberId: p.id, date, slot: s.slot, eat: !on }), { success: "Meal corrected" })}
                      >
                        {text}
                      </ConfirmButton>
                    ) : (
                      <span key={p.id} className={`badge ${look}`}>
                        {text}
                      </span>
                    );
                  })}
                </div>
              )}
              {(changeable || askable || cancellable) && (
                <div className="flex gap-2">
                  {!s.cancelled && (changeable || askable) && (
                    <button type="button" className="btn btn-soft btn-sm" onClick={() => setMenuFor(s)}>
                      {changeable ? "Change menu" : "Ask to change"}
                    </button>
                  )}
                  {cancellable && (
                    <ConfirmButton
                      className="btn btn-soft btn-sm"
                      disabled={pending}
                      confirmLabel={s.cancelled ? "Tap again: count it" : "Tap again: not cooking"}
                      onConfirm={() => run(() => setSlotCancelledAction({ date, slot: s.slot, cancelled: !s.cancelled }), { success: s.cancelled ? "Meal is back on" : "Meal cancelled" })}
                    >
                      {s.cancelled ? "Cook it after all" : "Cancel meal"}
                    </ConfirmButton>
                  )}
                </div>
              )}
              {!!ask && requested.includes(s.slot) && <p className="muted text-xs">A change has been asked. Vote under Menu requests above.</p>}
            </li>
          );
        })}
      </ul>
      {menuFor && (
        <Modal title={`${menuFor.label}: ${menuFor.locked || mayChange ? "change menu" : "ask for a change"}`} onClose={() => setMenuFor(null)}>
          <MenuChangeForm date={date} slot={menuFor} foods={foods} ask={menuFor.locked || mayChange ? null : ask} onDone={() => setMenuFor(null)} />
        </Modal>
      )}
    </section>
  );
}

/** Admins only: give one day's market duty to someone else. */
export function DutySwap({ date, dutyId, members }: { date: string; dutyId: string | null; members: MemberOption[] }) {
  const { run, pending } = useAction();
  // The new name shows at once, while it is being saved.
  const [shown, pick] = useOptimistic(dutyId, (_, id: string) => id);
  return (
    <select
      className="input w-36 shrink-0 py-1.5 text-sm"
      aria-label="Market person for this day"
      disabled={pending}
      value={shown ?? ""}
      onChange={(e) => {
        const memberId = e.target.value || null;
        run(() => setDateDutyAction({ date, memberId }), { success: "Market duty updated", optimistic: memberId ? () => pick(memberId) : undefined });
      }}
    >
      <option value="">{dutyId ? "Back to the weekly plan" : "Nobody"}</option>
      {members
        .filter((m) => !m.left)
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
    </select>
  );
}
