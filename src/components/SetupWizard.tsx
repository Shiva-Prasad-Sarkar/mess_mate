"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cutoffStamp, DEFAULT_SLOTS, enabledSlots, type Pattern, type SlotKey } from "@/lib/meals";
import { MAX_PERIOD_DAYS, periodEndFor } from "@/lib/periods";
import { addDays, addMonths, formatDate, formatTime, isDate, isValidTimeZone, localNow, monthOf, monthStart, WEEK_ORDER, WEEKDAYS } from "@/lib/time";
import { createMessAction } from "@/server/actions";
import { Icon } from "./Icon";
import { EVERY_MEAL, PatternEditor } from "./PatternEditor";
import { fromDrafts, SlotFields, toDrafts, toUnits } from "./SlotFields";
import { Chip, Field, useAction, useToast } from "./ui";

const STEPS = ["Your mess", "Meal times", "Members", "Food", "Routine", "Market", "Dates", "Review"];

const STARTER_FOODS = [
  { key: "f1", name: "Rice + Egg", units: "0.5" },
  { key: "f2", name: "Rice + Chicken", units: "1" },
  { key: "f3", name: "Rice + Fish", units: "1" },
  { key: "f4", name: "Rice + Vegetable + Dal", units: "0.5" },
  { key: "f5", name: "Paratha + Egg", units: "0.5" },
];

type Person = { name: string; pattern: Pattern };

export function SetupWizard({ userName }: { userName: string }) {
  const router = useRouter();
  const toast = useToast();
  const { run, pending } = useAction();
  const [step, setStep] = useState(0);

  const [name, setName] = useState("");
  const [myName, setMyName] = useState(userName);
  const [currency, setCurrency] = useState("৳");
  const [timezone, setTimezone] = useState("Asia/Dhaka");
  // Empty means "today" in the mess's time zone.
  const [chosenStart, setStartDate] = useState("");
  const [countPassed, setCountPassed] = useState(false);
  const [finalChoice, setFinalChoice] = useState<"month" | "date">("month");
  const [chosenFinal, setFinalDate] = useState("");
  const [slots, setSlots] = useState(() => toDrafts(DEFAULT_SLOTS));
  const [myPattern, setMyPattern] = useState<Pattern>(EVERY_MEAL);
  const [others, setOthers] = useState<Person[]>(() => Array.from({ length: 3 }, () => ({ name: "", pattern: EVERY_MEAL })));
  const [foods, setFoods] = useState(STARTER_FOODS);
  const [routine, setRoutine] = useState<Record<string, string>>({});
  const [duty, setDuty] = useState<Record<number, number>>({});

  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) setTimezone(tz);
  }, []);
  // Braces matter: newer browsers return a promise from scrollTo, which React would treat as a cleanup.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  const config = fromDrafts(slots);
  const active = enabledSlots(config);
  const names = [myName.trim() || "You", ...others.map((o, i) => o.name.trim() || `Member ${i + 2}`)];
  const usableFoods = foods.filter((f) => f.name.trim());

  const now = localNow(isValidTimeZone(timezone) ? timezone : "UTC");
  const today = now.date;
  const start = isDate(chosenStart) ? chosenStart : today;
  const startOrToday = start > today ? start : today;
  const monthEndDate = periodEndFor(startOrToday, null);
  const finalDate = finalChoice === "date" ? (isDate(chosenFinal) ? chosenFinal : monthEndDate) : null;
  const latestFinal = addDays(startOrToday, MAX_PERIOD_DAYS);
  // Meals that can no longer be switched: left out unless the box is ticked.
  const passed =
    start === today
      ? [today, addDays(today, 1)].flatMap((date) =>
          active
            .filter((slot) => now.stamp >= cutoffStamp(date, config[slot]))
            .map((slot) => (date === today ? `today's ${config[slot].label}` : `tomorrow's ${config[slot].label}`)),
        )
      : [];

  const setCount = (count: number) => {
    const extra = Math.max(0, Math.min(40, (count || 1) - 1));
    setOthers((list) => Array.from({ length: extra }, (_, i) => list[i] ?? { name: "", pattern: EVERY_MEAL }));
  };

  const problem = (): string | null => {
    if (step === 0 && name.trim().length < 2) return "Give your mess a name";
    if (step === 0 && !myName.trim()) return "Write your name";
    if (step === 1 && active.length === 0) return "Turn on at least one meal";
    if (step === 6) {
      if (start < addDays(today, -366)) return "The start date can be at most a year back";
      if (start > addDays(today, 62)) return "The start date can be at most two months ahead";
      if (finalDate && finalDate < start) return "The final calculation cannot be before the start date";
      if (finalDate && finalDate > latestFinal) return "Pick a final calculation date within three months";
    }
    if (step === 2) {
      if (others.some((o) => !o.name.trim())) return "Write every member's name";
      const all = names.map((n) => n.toLowerCase());
      if (new Set(all).size !== all.length) return "Two members have the same name";
    }
    return null;
  };

  const next = () => {
    const issue = problem();
    if (issue) return toast(issue, true);
    setStep(step + 1);
  };

  const create = () =>
    run(
      () =>
        createMessAction({
          name,
          myName,
          myPattern,
          currency,
          timezone,
          startDate: start,
          skipPassedToday: !countPassed,
          finalDate,
          slots: config,
          members: others,
          foods: usableFoods.map((f) => ({ key: f.key, name: f.name, units: toUnits(f.units) })),
          routine: WEEK_ORDER.flatMap((weekday) =>
            active
              .map((slot) => ({ weekday, slot, foodKey: routine[`${weekday}|${slot}`] ?? "" }))
              .filter((cell) => usableFoods.some((f) => f.key === cell.foodKey)),
          ),
          duty: Object.entries(duty)
            .filter(([, member]) => member < names.length)
            .map(([weekday, member]) => ({ weekday: Number(weekday), member })),
        }),
      { success: "Your mess is ready", onDone: () => router.replace("/invite?new=1") },
    );

  const copyFirstDay = () => {
    const copy = { ...routine };
    for (const day of WEEK_ORDER.slice(1)) {
      for (const slot of active) copy[`${day}|${slot}`] = routine[`${WEEK_ORDER[0]}|${slot}`] ?? "";
    }
    setRoutine(copy);
  };

  const rotate = () => setDuty(Object.fromEntries(WEEK_ORDER.map((day, i) => [day, i % names.length])));

  const label = (slot: SlotKey) => config[slot].label;

  return (
    <div className="space-y-4">
      <div>
        <p className="muted text-xs font-bold uppercase">
          Step {step + 1} of {STEPS.length}
        </p>
        <h2 className="text-xl font-extrabold">{STEPS[step]}</h2>
        <div className="mt-2 flex gap-1">
          {STEPS.map((s, i) => (
            <span key={s} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-emerald-600" : "bg-stone-300 dark:bg-stone-800"}`} />
          ))}
        </div>
      </div>

      {step === 0 && (
        <div className="card space-y-4">
          <Field label="Mess name">
            <input className="input" value={name} maxLength={50} placeholder="Green House Mess" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Your name (as members know you)">
            <input className="input" value={myName} maxLength={40} onChange={(e) => setMyName(e.target.value)} />
          </Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Currency">
              <input className="input" value={currency} maxLength={4} onChange={(e) => setCurrency(e.target.value)} />
            </Field>
            <div className="col-span-2">
              <Field label="Time zone">
                <input className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
              </Field>
            </div>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="card space-y-3">
          <p className="muted">
            Which meals does your mess cook, and until when can members change them? After that time they have to ask.
          </p>
          <SlotFields value={slots} onChange={setSlots} />
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <div className="card">
            <Field label="How many people eat here, including you?">
              <input className="input" type="number" min={1} max={41} value={others.length + 1} onChange={(e) => setCount(Number(e.target.value))} />
            </Field>
            <p className="muted mt-2 text-xs">Pick the meals each person usually eats. They can change any day later.</p>
          </div>
          <div className="card space-y-2">
            <p className="font-bold">{myName || "You"} (you)</p>
            <PatternEditor slots={config} value={myPattern} onChange={setMyPattern} />
          </div>
          {others.map((person, i) => {
            const update = (patch: Partial<Person>) => setOthers(others.map((o, j) => (j === i ? { ...o, ...patch } : o)));
            return (
              <div key={i} className="card space-y-2">
                <Field label={`Member ${i + 2}`}>
                  <input className="input" value={person.name} maxLength={40} placeholder="Name" onChange={(e) => update({ name: e.target.value })} />
                </Field>
                <PatternEditor slots={config} value={person.pattern} onChange={(pattern) => update({ pattern })} />
              </div>
            );
          })}
        </div>
      )}

      {step === 3 && (
        <div className="card space-y-3">
          <p className="muted">
            List what you cook and how many meals each one counts as. For example rice + egg 0.5, rice + chicken 1.
          </p>
          {foods.map((food, i) => {
            const update = (patch: Partial<typeof food>) => setFoods(foods.map((f, j) => (j === i ? { ...f, ...patch } : f)));
            return (
              <div key={food.key} className="flex gap-2">
                <input className="input" aria-label="Food name" placeholder="Food name" value={food.name} maxLength={40} onChange={(e) => update({ name: e.target.value })} />
                <input className="input w-20 shrink-0" aria-label="Meal units" type="number" step="0.25" min="0" max="10" value={food.units} onChange={(e) => update({ units: e.target.value })} />
                <button type="button" aria-label={`Remove ${food.name}`} className="btn btn-danger btn-sm shrink-0" onClick={() => setFoods(foods.filter((_, j) => j !== i))}>
                  <Icon name="trash" className="size-4" />
                </button>
              </div>
            );
          })}
          <button type="button" className="btn btn-soft w-full" onClick={() => setFoods([...foods, { key: `f${Date.now()}`, name: "", units: "1" }])}>
            <Icon name="plus" className="size-5" />
            Add food
          </button>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-3">
          <div className="card space-y-2">
            <p className="muted">What is usually cooked each day? Leave blank if it varies.</p>
            <button type="button" className="btn btn-soft btn-sm" onClick={copyFirstDay}>
              Copy {WEEKDAYS[WEEK_ORDER[0]]} to all days
            </button>
          </div>
          {WEEK_ORDER.map((day) => (
            <div key={day} className="card space-y-2">
              <p className="font-bold">{WEEKDAYS[day]}</p>
              {active.map((slot) => (
                <label key={slot} className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-sm">{label(slot)}</span>
                  <select className="input" value={routine[`${day}|${slot}`] ?? ""} onChange={(e) => setRoutine({ ...routine, [`${day}|${slot}`]: e.target.value })}>
                    <option value="">Not fixed</option>
                    {usableFoods.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.name} ({f.units})
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          ))}
        </div>
      )}

      {step === 5 && (
        <div className="card space-y-3">
          <div className="row">
            <p className="muted">Who does the market on which day?</p>
            <button type="button" className="btn btn-soft btn-sm shrink-0" onClick={rotate}>
              Take turns
            </button>
          </div>
          {WEEK_ORDER.map((day) => (
            <label key={day} className="flex items-center gap-2">
              <span className="w-24 shrink-0 text-sm font-semibold">{WEEKDAYS[day]}</span>
              <select
                className="input"
                value={duty[day] ?? ""}
                onChange={(e) => {
                  const copy = { ...duty };
                  if (e.target.value === "") delete copy[day];
                  else copy[day] = Number(e.target.value);
                  setDuty(copy);
                }}
              >
                <option value="">Nobody</option>
                {names.map((n, i) => (
                  <option key={i} value={i}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}

      {step === 6 && (
        <div className="space-y-3">
          <div className="card space-y-3">
            <Field label="Count meals from">
              <input className="input" type="date" min={addDays(today, -366)} max={addDays(today, 62)} value={start} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["Today", today],
                  ["1st of this month", monthStart(monthOf(today))],
                  ["1st of next month", monthStart(addMonths(monthOf(today), 1))],
                ] as const
              ).map(([title, date]) => (
                <Chip key={title} active={start === date} onClick={() => setStartDate(date === today ? "" : date)}>
                  {title}
                </Chip>
              ))}
            </div>
            {start < today && <p className="muted">Meals since {formatDate(start)} are filled in from each member's usual meals. You can correct any of them later.</p>}
            {start > today && <p className="muted">Nothing is counted before {formatDate(start)}.</p>}
            {passed.length > 0 && (
              <label className="choice">
                <input type="checkbox" className="mt-0.5 size-4 accent-emerald-700" checked={countPassed} onChange={(e) => setCountPassed(e.target.checked)} />
                <span>
                  <b>Also count {passed.join(", ")}</b>
                  <span className="muted block text-xs">The cutoff has already passed. Left unticked, it is not counted for anyone.</span>
                </span>
              </label>
            )}
          </div>
          <div className="card space-y-3">
            <h3 className="card-title">When do you want the final calculation?</h3>
            <label className="choice">
              <input type="radio" name="final" className="mt-0.5 size-4 accent-emerald-700" checked={finalChoice === "month"} onChange={() => setFinalChoice("month")} />
              <span>
                <b>At the end of every month</b>
                <span className="muted block text-xs">Next one: {formatDate(monthEndDate)}</span>
              </span>
            </label>
            <label className="choice">
              <input type="radio" name="final" className="mt-0.5 size-4 accent-emerald-700" checked={finalChoice === "date"} onChange={() => setFinalChoice("date")} />
              <span>
                <b>On a date I choose</b>
                <span className="muted block text-xs">After that, every month on the same day.</span>
              </span>
            </label>
            {finalDate && (
              <Field label="Final calculation date">
                <input className="input" type="date" min={start} max={latestFinal} value={finalDate} onChange={(e) => setFinalDate(e.target.value)} />
              </Field>
            )}
            <p className="muted text-xs">You can also see the calculation for any date, at any time.</p>
          </div>
        </div>
      )}

      {step === 7 && (
        <div className="card space-y-3 text-sm">
          <p className="text-lg font-extrabold">{name}</p>
          <p>
            <b>{names.length} members:</b> {names.join(", ")}
          </p>
          <p>
            <b>Meals:</b>{" "}
            {active.map((s) => `${label(s)} (closes ${formatTime(config[s].cutoff)}${config[s].dayOffset ? " the night before" : ""})`).join(", ")}
          </p>
          <p>
            <b>Foods:</b> {usableFoods.map((f) => `${f.name} = ${f.units}`).join(", ") || "none yet"}
          </p>
          <p>
            <b>Market days set:</b> {Object.keys(duty).length} of 7
          </p>
          <p>
            <b>Counting starts:</b> {formatDate(start)}
            {start === today ? " (today)" : ""}
          </p>
          <p>
            <b>Final calculation:</b>{" "}
            {finalDate
              ? `${formatDate(finalDate)}, then every month on day ${Number(finalDate.slice(8))}`
              : `at the end of every month (next: ${formatDate(monthEndDate)})`}
          </p>
          <p className="muted">Everything can be changed later.</p>
        </div>
      )}

      <div className="flex gap-2">
        {step > 0 && (
          <button type="button" className="btn btn-soft flex-1 py-3" onClick={() => setStep(step - 1)}>
            Back
          </button>
        )}
        {step < STEPS.length - 1 ? (
          <button type="button" className="btn btn-primary flex-1 py-3" onClick={next}>
            Next
          </button>
        ) : (
          <button type="button" className="btn btn-primary flex-1 py-3" onClick={create} disabled={pending}>
            {pending ? "Creating…" : "Create mess"}
          </button>
        )}
      </div>
    </div>
  );
}
