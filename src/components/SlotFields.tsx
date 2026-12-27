"use client";

import { SLOT_KEYS, type SlotsConfig } from "@/lib/meals";
import { Field, Toggle } from "./ui";

/** Slot settings as edited in forms: units are typed as text ("0.5"). */
export type SlotDraft = { enabled: boolean; label: string; cutoff: string; dayOffset: 0 | -1; units: string };
export type SlotDrafts = Record<(typeof SLOT_KEYS)[number], SlotDraft>;

export const toUnits = (text: string) => Math.round(Number(text || "0") * 100);

export function toDrafts(slots: SlotsConfig): SlotDrafts {
  return Object.fromEntries(
    SLOT_KEYS.map((k) => [k, { ...slots[k], units: String(slots[k].units / 100) }]),
  ) as SlotDrafts;
}

export function fromDrafts(drafts: SlotDrafts): SlotsConfig {
  return Object.fromEntries(
    SLOT_KEYS.map((k) => [k, { ...drafts[k], units: toUnits(drafts[k].units) }]),
  ) as SlotsConfig;
}

export function SlotFields({
  value,
  onChange,
  disabled,
}: {
  value: SlotDrafts;
  onChange: (value: SlotDrafts) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-3">
      {SLOT_KEYS.map((key) => {
        const slot = value[key];
        const set = (patch: Partial<SlotDraft>) => onChange({ ...value, [key]: { ...slot, ...patch } });
        return (
          <fieldset key={key} disabled={disabled} className="rounded-xl border border-stone-200 p-3 dark:border-stone-800">
            <div className="row">
              <span className="font-bold">{slot.label || key}</span>
              <Toggle checked={slot.enabled} disabled={disabled} label={`Serve ${slot.label}`} onChange={(enabled) => set({ enabled })} />
            </div>
            {slot.enabled && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Field label="Name">
                  <input className="input" value={slot.label} maxLength={20} onChange={(e) => set({ label: e.target.value })} />
                </Field>
                <Field label="Meal units if no food set">
                  <input className="input" type="number" step="0.25" min="0" max="10" value={slot.units} onChange={(e) => set({ units: e.target.value })} />
                </Field>
                <Field label="Changes close at">
                  <input className="input" type="time" value={slot.cutoff} onChange={(e) => set({ cutoff: e.target.value })} />
                </Field>
                <Field label="On which day">
                  <select className="input" value={slot.dayOffset} onChange={(e) => set({ dayOffset: Number(e.target.value) as 0 | -1 })}>
                    <option value={0}>Same day</option>
                    <option value={-1}>Night before</option>
                  </select>
                </Field>
              </div>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
