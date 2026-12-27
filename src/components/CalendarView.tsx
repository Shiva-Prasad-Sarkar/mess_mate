"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SlotKey } from "@/lib/meals";
import { addDays, dateRange, formatDay, WEEK_ORDER, weekdayOf, WEEKDAYS_SHORT } from "@/lib/time";
import { setMealsAction } from "@/server/actions";
import type { SlotOption } from "./forms";
import { Chip, Field, useAction } from "./ui";

export type CalendarDay = {
  date: string;
  duty: boolean;
  slots: { slot: SlotKey; locked: boolean; cancelled: boolean; counted: boolean; eat: boolean; guests: number }[];
};

export function CalendarView({
  days,
  slots,
  today,
  startDate,
  firstOpen,
  memberId,
  meId,
  members,
  canEdit,
}: {
  days: CalendarDay[];
  slots: SlotOption[];
  today: string;
  startDate: string;
  firstOpen: string;
  memberId: string;
  meId: string;
  members: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const [selected, setSelected] = useState<string[]>([]);
  const [chosen, setChosen] = useState<SlotKey[]>(slots.map((s) => s.key));
  const [range, setRange] = useState({ from: firstOpen, to: addDays(firstOpen, 9) });

  const blanks = days.length ? WEEK_ORDER.indexOf(weekdayOf(days[0].date)) : 0;
  const toggle = (date: string) =>
    setSelected((list) => (list.includes(date) ? list.filter((d) => d !== date) : [...list, date].sort()));
  const select = (from: string, to: string) => {
    if (from && to && from <= to) setSelected(dateRange(from, to).slice(0, 124));
  };
  const apply = (eat: boolean) =>
    run(() => setMealsAction({ memberId, dates: selected, slots: chosen, eat }), {
      success: (data) => {
        const { changed, locked } = data as { changed: number; locked: number };
        const skipped = locked ? ` ${locked} already locked.` : "";
        return changed ? `${changed} meal${changed > 1 ? "s" : ""} turned ${eat ? "ON" : "OFF"}.${skipped}` : `Nothing changed.${skipped}`;
      },
      onDone: () => setSelected([]),
    });

  return (
    <div className="space-y-4">
      {members.length > 1 && (
        <Field label="Showing meals of">
          <select className="input" value={memberId} onChange={(e) => router.push(`/calendar?member=${e.target.value}`)}>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.id === meId ? " (you)" : ""}
              </option>
            ))}
          </select>
        </Field>
      )}

      <section className="card !p-2">
        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEK_ORDER.map((d) => (
            <span key={d} className="muted py-1 text-[11px] font-bold">
              {WEEKDAYS_SHORT[d]}
            </span>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {days.map((day) => {
            if (day.date < startDate) {
              return (
                <span key={day.date} className="muted flex aspect-[4/5] items-center justify-center text-sm opacity-40">
                  {Number(day.date.slice(8))}
                </span>
              );
            }
            const past = day.date < today;
            const isSelected = selected.includes(day.date);
            const describe = day.slots
              .map((s) => `${slots.find((x) => x.key === s.slot)?.label ?? s.slot} ${s.cancelled ? "cancelled" : s.eat ? "on" : "off"}`)
              .join(", ");
            const body = (
              <>
                <span className={`text-sm font-bold ${day.duty ? "underline decoration-amber-500 decoration-2 underline-offset-2" : ""}`}>
                  {Number(day.date.slice(8))}
                </span>
                <span className="flex h-2.5 items-center gap-0.5">
                  {day.slots.map((s) => (
                    <span
                      key={s.slot}
                      className={`size-2 rounded-full ${
                        s.cancelled
                          ? "bg-rose-400"
                          : !s.counted
                            ? "bg-transparent"
                            : s.eat
                              ? "bg-emerald-600"
                              : "border border-stone-400"
                      }`}
                    />
                  ))}
                </span>
                <span className="h-3 text-[10px] leading-3 font-bold text-emerald-700 dark:text-emerald-400">
                  {day.slots.reduce((a, s) => a + s.guests, 0) ? `+${day.slots.reduce((a, s) => a + s.guests, 0)}` : ""}
                </span>
              </>
            );
            const base = "flex aspect-[4/5] flex-col items-center justify-center rounded-lg border";
            const border = isSelected
              ? "border-emerald-600 bg-emerald-100 dark:bg-emerald-950"
              : day.date === today
                ? "border-stone-900 dark:border-stone-100"
                : "border-transparent";
            return past || !canEdit ? (
              <Link key={day.date} href={`/home?d=${day.date}`} aria-label={`${formatDay(day.date)}: ${describe}`} className={`${base} ${border} opacity-50`}>
                {body}
              </Link>
            ) : (
              <button
                key={day.date}
                type="button"
                aria-pressed={isSelected}
                aria-label={`${formatDay(day.date)}: ${describe}`}
                onClick={() => toggle(day.date)}
                className={`${base} ${border} cursor-pointer`}
              >
                {body}
              </button>
            );
          })}
        </div>
        <div className="muted mt-2 space-y-1 text-center text-[11px]">
          <p className="flex items-center justify-center gap-3">
            {[
              ["bg-emerald-600", "eating"],
              ["border border-stone-400", "off"],
              ["bg-rose-400", "cancelled"],
            ].map(([dot, label]) => (
              <span key={label} className="flex items-center gap-1">
                <span className={`size-2 rounded-full ${dot}`} />
                {label}
              </span>
            ))}
          </p>
          <p>Dots: {slots.map((s) => s.label).join(", ")}. Underlined date: market day.</p>
        </div>
      </section>

      {canEdit && (
        <>
          <section className="card space-y-3">
            <h2 className="card-title">Pick many days</h2>
            <div className="flex flex-wrap gap-2">
              {[7, 10, 30].map((n) => (
                <button key={n} type="button" className="btn btn-soft btn-sm" onClick={() => select(firstOpen, addDays(firstOpen, n - 1))}>
                  Next {n} days
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="From">
                <input className="input" type="date" min={today > startDate ? today : startDate} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
              </Field>
              <Field label="To">
                <input className="input" type="date" min={range.from} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
              </Field>
            </div>
            <button type="button" className="btn btn-soft w-full" onClick={() => select(range.from, range.to)}>
              Select these dates
            </button>
            <p className="muted text-xs">Or tap single dates on the calendar.</p>
          </section>

          {selected.length > 0 && (
            <section className="card sticky bottom-20 z-20 space-y-3 border-emerald-500 shadow-lg">
              <div className="row">
                <p className="font-bold">
                  {selected.length} day{selected.length > 1 ? "s" : ""}
                  <span className="muted font-normal">
                    {" "}
                    · {formatDay(selected[0])}
                    {selected.length > 1 ? ` to ${formatDay(selected.at(-1)!)}` : ""}
                  </span>
                </p>
                <button type="button" className="btn btn-soft btn-sm" onClick={() => setSelected([])}>
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {slots.map((s) => (
                  <Chip key={s.key} active={chosen.includes(s.key)} onClick={() => setChosen(chosen.includes(s.key) ? chosen.filter((x) => x !== s.key) : [...chosen, s.key])}>
                    {s.label}
                  </Chip>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn btn-primary" disabled={pending || !chosen.length} onClick={() => apply(true)}>
                  Turn ON
                </button>
                <button type="button" className="btn btn-danger" disabled={pending || !chosen.length} onClick={() => apply(false)}>
                  Turn OFF
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
