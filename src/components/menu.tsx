"use client";

import { useOptimistic, useState } from "react";
import type { SlotKey } from "@/lib/meals";
import { formatDay, WEEK_ORDER, WEEKDAYS } from "@/lib/time";
import { archiveFoodAction, saveFoodAction, saveRoutineAction, saveWeeklyDutyAction } from "@/server/actions";
import type { MemberOption, SlotOption } from "./forms";
import { DutySwap } from "./home";
import { Icon } from "./Icon";
import { ConfirmButton, Field, ModalButton, useAction } from "./ui";

export type FoodItem = { id: string; name: string; units: string };

export function RoutineCard({
  slots,
  foods,
  routine,
  todayWeekday,
  isAdmin,
}: {
  slots: SlotOption[];
  foods: FoodItem[];
  /** "weekday|slot" -> food id */
  routine: Record<string, string>;
  todayWeekday: number;
  isAdmin: boolean;
}) {
  const { run, pending } = useAction();
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const food = (id: string) => foods.find((f) => f.id === id);

  const save = () =>
    run(
      () =>
        saveRoutineAction({
          cells: WEEK_ORDER.flatMap((weekday) =>
            slots.map((s) => ({ weekday, slot: s.key as SlotKey, foodId: draft![`${weekday}|${s.key}`] || null })),
          ),
        }),
      { success: "Routine saved", onDone: () => setDraft(null) },
    );

  return (
    <section className="card">
      <div className="row">
        <h2 className="card-title">Weekly food routine</h2>
        {isAdmin &&
          (draft ? (
            <div className="flex gap-2">
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={save}>
                Save
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setDraft({ ...routine })}>
              Edit
            </button>
          ))}
      </div>
      <ul className="list">
        {WEEK_ORDER.map((day) => (
          <li key={day} className={`py-2 ${day === todayWeekday ? "-mx-2 rounded-lg bg-emerald-50 px-2 dark:bg-emerald-950" : ""}`}>
            <p className="font-bold">
              {WEEKDAYS[day]}
              {day === todayWeekday && <span className="badge badge-green ml-2">today</span>}
            </p>
            {slots.map((s) => {
              const key = `${day}|${s.key}`;
              const item = food(routine[key]);
              return draft ? (
                <label key={s.key} className="mt-1 flex items-center gap-2">
                  <span className="w-20 shrink-0 text-sm">{s.label}</span>
                  <select className="input py-1.5 text-sm" value={draft[key] ?? ""} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}>
                    <option value="">Not fixed</option>
                    {foods.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.units})
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p key={s.key} className="flex gap-2 text-sm">
                  <span className="muted w-20 shrink-0">{s.label}</span>
                  <span>
                    {item ? (
                      <>
                        {item.name} <span className="muted">· {item.units}</span>
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </span>
                </p>
              );
            })}
          </li>
        ))}
      </ul>
    </section>
  );
}

function FoodForm({ food, onDone }: { food?: FoodItem; onDone: () => void }) {
  const { run, pending } = useAction();
  const [form, setForm] = useState({ name: food?.name ?? "", units: food?.units ?? "1" });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveFoodAction({ id: food?.id, name: form.name, units: Math.round(Number(form.units) * 100) }), { success: "Food saved", onDone });
      }}
    >
      <Field label="Food name">
        <input className="input" required maxLength={40} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </Field>
      <Field label="Counts as how many meals?" hint="Changing this affects only meals that are not locked yet.">
        <input className="input" type="number" step="0.25" min="0" max="10" required value={form.units} onChange={(e) => setForm({ ...form, units: e.target.value })} />
      </Field>
      <button className="btn btn-primary w-full" disabled={pending}>
        Save
      </button>
    </form>
  );
}

export function FoodCard({ foods, isAdmin }: { foods: FoodItem[]; isAdmin: boolean }) {
  const { run, pending } = useAction();
  return (
    <section className="card">
      <div className="row">
        <h2 className="card-title">Foods and meal units</h2>
        {isAdmin && (
          <ModalButton
            title="Add food"
            label={
              <>
                <Icon name="plus" className="size-4" />
                Add food
              </>
            }
            className="btn btn-soft btn-sm"
          >
            {(close) => <FoodForm onDone={close} />}
          </ModalButton>
        )}
      </div>
      <ul className="list">
        {foods.map((f) => (
          <li key={f.id} className="row py-2">
            <span className="min-w-0 break-words">
              {f.name} <span className="badge badge-gray">{f.units} meal</span>
            </span>
            {isAdmin && (
              <span className="flex shrink-0 gap-2">
                <ModalButton title="Edit food" label="Edit" className="btn btn-soft btn-sm">
                  {(close) => <FoodForm food={f} onDone={close} />}
                </ModalButton>
                <ConfirmButton disabled={pending} confirmLabel="Remove?" onConfirm={() => run(() => archiveFoodAction({ id: f.id }), { success: "Food removed" })}>
                  <Icon name="trash" className="size-4" />
                  <span className="sr-only">Remove {f.name}</span>
                </ConfirmButton>
              </span>
            )}
          </li>
        ))}
      </ul>
      {foods.length === 0 && <p className="muted mt-2">No foods yet.</p>}
    </section>
  );
}

export function MarketCard({
  weekly,
  upcoming,
  members,
  meId,
  isAdmin,
  active,
}: {
  weekly: Record<number, string>;
  upcoming: { date: string; memberId: string | null; swapped: boolean }[];
  members: MemberOption[];
  meId: string;
  isAdmin: boolean;
  active: boolean;
}) {
  const { run, pending } = useAction();
  const name = (id: string | null) => members.find((m) => m.id === id)?.name ?? "Nobody";
  // The list shows the new choice at once, while it is being saved.
  const [shown, choose] = useOptimistic(weekly, (week, change: { day: number; id: string }) => ({ ...week, [change.day]: change.id }));
  return (
    <section id="market" className="card scroll-mt-20">
      <h2 className="card-title">Market schedule</h2>
      <p className="muted text-xs">Every week</p>
      <ul className="list">
        {WEEK_ORDER.map((day) => (
          <li key={day} className="row py-2">
            <span className="text-sm font-semibold">{WEEKDAYS[day]}</span>
            {isAdmin ? (
              <select
                className="input w-44 py-1.5 text-sm"
                aria-label={`Market person on ${WEEKDAYS[day]}`}
                disabled={pending}
                value={shown[day] ?? ""}
                onChange={(e) => {
                  const id = e.target.value;
                  run(() => saveWeeklyDutyAction({ duty: [{ weekday: day, memberId: id || null }] }), {
                    success: "Schedule saved",
                    optimistic: () => choose({ day, id }),
                  });
                }}
              >
                <option value="">Nobody</option>
                {members
                  .filter((m) => !m.left)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            ) : (
              <span className={`text-sm ${weekly[day] === meId ? "font-bold text-emerald-700 dark:text-emerald-400" : ""}`}>{name(weekly[day] ?? null)}</span>
            )}
          </li>
        ))}
      </ul>
      <p className="muted mt-3 text-xs">
        Next two weeks. {isAdmin ? "Change a single day here." : "Only an admin can change who shops."}
      </p>
      <ul className="list">
        {upcoming.map((u) => (
          <li key={u.date} className="row py-2">
            <span className="text-sm">
              {formatDay(u.date)} {u.swapped && <span className="badge badge-amber">changed</span>}
            </span>
            {active && isAdmin ? (
              <DutySwap date={u.date} dutyId={u.memberId} members={members} />
            ) : (
              <span className={`text-sm ${u.memberId === meId ? "font-bold text-emerald-700 dark:text-emerald-400" : ""}`}>{name(u.memberId)}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
