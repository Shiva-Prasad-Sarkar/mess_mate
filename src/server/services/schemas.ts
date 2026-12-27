import { z } from "zod";
import { SLOT_KEYS } from "@/lib/meals";
import { isDate } from "@/lib/time";

export const zDate = z.string().refine(isDate, "Pick a valid date");
export const zSlot = z.enum(SLOT_KEYS);
export const zId = z.string().min(1).max(40);
export const zUnits = z.number().int("Use at most two decimals").min(0).max(1000, "Units look too large");
export const zNote = z
  .string()
  .trim()
  .max(300, "Keep it under 300 characters")
  .optional()
  .transform((v) => v || null);

const zBits = z.number().int().min(0).max(127);
export const zPattern = z.object({ breakfast: zBits, lunch: zBits, dinner: zBits });

const zSlotConfig = z.object({
  enabled: z.boolean(),
  label: z.string().trim().min(1, "Every meal needs a name").max(20),
  cutoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a cutoff time"),
  dayOffset: z.union([z.literal(0), z.literal(-1)]),
  units: zUnits,
});

export const zSlots = z
  .object({ breakfast: zSlotConfig, lunch: zSlotConfig, dinner: zSlotConfig })
  .refine((s) => s.breakfast.enabled || s.lunch.enabled || s.dinner.enabled, "Turn on at least one meal");
