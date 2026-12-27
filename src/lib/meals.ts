import { addDays, weekdayOf } from "./time";

export const SLOT_KEYS = ["breakfast", "lunch", "dinner"] as const;
export type SlotKey = (typeof SLOT_KEYS)[number];

export type SlotConfig = {
  enabled: boolean;
  label: string;
  /** "HH:MM" after which members can no longer change the meal themselves. */
  cutoff: string;
  /** 0 = cutoff on the same day, -1 = on the night before. */
  dayOffset: 0 | -1;
  /** Meal units (hundredths) used when no food is set for the slot. */
  units: number;
};

export type SlotsConfig = Record<SlotKey, SlotConfig>;

/** For every slot a 7-bit weekday mask (bit 0 = Sunday) of the days a member usually eats. */
export type Pattern = Record<SlotKey, number>;

export const ALL_WEEK = 127;

export const DEFAULT_SLOTS: SlotsConfig = {
  breakfast: { enabled: true, label: "Breakfast", cutoff: "08:00", dayOffset: 0, units: 50 },
  lunch: { enabled: true, label: "Lunch", cutoff: "10:00", dayOffset: 0, units: 100 },
  dinner: { enabled: true, label: "Dinner", cutoff: "17:00", dayOffset: 0, units: 100 },
};

export function enabledSlots(slots: SlotsConfig): SlotKey[] {
  return SLOT_KEYS.filter((k) => slots[k].enabled);
}

export function patternAllows(pattern: Pattern, slot: SlotKey, date: string): boolean {
  return ((pattern[slot] >> weekdayOf(date)) & 1) === 1;
}

export function cutoffStamp(date: string, cfg: SlotConfig): string {
  return `${addDays(date, cfg.dayOffset)} ${cfg.cutoff}`;
}

/** Meal units are stored as hundredths: 50 -> "0.5", 100 -> "1". */
export function formatUnits(hundredths: number): string {
  return String(Math.round(hundredths) / 100);
}
