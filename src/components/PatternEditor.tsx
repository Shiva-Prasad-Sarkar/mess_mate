"use client";

import { useState } from "react";
import { ALL_WEEK, enabledSlots, type Pattern, type SlotsConfig } from "@/lib/meals";
import { WEEK_ORDER, WEEKDAYS, WEEKDAYS_SHORT } from "@/lib/time";
import { Chip } from "./ui";

export const EVERY_MEAL: Pattern = { breakfast: ALL_WEEK, lunch: ALL_WEEK, dinner: ALL_WEEK };

const dayCount = (mask: number) => WEEK_ORDER.filter((d) => (mask >> d) & 1).length;

/** Which meals someone usually eats, optionally different per weekday. */
export function PatternEditor({
  slots,
  value,
  onChange,
}: {
  slots: SlotsConfig;
  value: Pattern;
  onChange: (value: Pattern) => void;
}) {
  const active = enabledSlots(slots);
  const [showDays, setShowDays] = useState(() => active.some((s) => value[s] !== 0 && value[s] !== ALL_WEEK));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {active.map((slot) => (
          <Chip key={slot} active={value[slot] !== 0} onClick={() => onChange({ ...value, [slot]: value[slot] ? 0 : ALL_WEEK })}>
            {slots[slot].label}
            {value[slot] !== 0 && value[slot] !== ALL_WEEK ? ` (${dayCount(value[slot])}d)` : ""}
          </Chip>
        ))}
      </div>
      <button type="button" className="cursor-pointer text-xs font-semibold text-emerald-700 dark:text-emerald-400" onClick={() => setShowDays(!showDays)}>
        {showDays ? "Hide weekdays" : "Different on some weekdays?"}
      </button>
      {showDays && (
        <div className="space-y-1.5">
          {active.map((slot) => (
            <div key={slot} className="flex items-center gap-1">
              <span className="w-20 shrink-0 truncate text-xs font-semibold">{slots[slot].label}</span>
              {WEEK_ORDER.map((d) => {
                const on = ((value[slot] >> d) & 1) === 1;
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${slots[slot].label} on ${WEEKDAYS[d]}`}
                    onClick={() => onChange({ ...value, [slot]: value[slot] ^ (1 << d) })}
                    className={`h-8 flex-1 cursor-pointer rounded-md text-[11px] font-bold ${
                      on ? "bg-emerald-600 text-white" : "bg-stone-100 text-stone-400 dark:bg-stone-800"
                    }`}
                  >
                    {WEEKDAYS_SHORT[d].slice(0, 2)}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
