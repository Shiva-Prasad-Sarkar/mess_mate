import { createHash, randomBytes, randomInt } from "node:crypto";
import { z } from "zod";

/** An error whose message is safe to show to the user. */
export class AppError extends Error {}

export function fail(message: string): never {
  throw new AppError(message);
}

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue.path.join(".");
    fail(field ? `${field}: ${issue.message}` : issue.message);
  }
  return result.data;
}

export const newId = () => randomBytes(12).toString("base64url");
export const newToken = () => randomBytes(32).toString("base64url");
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** Letters and digits that cannot be confused with each other (no 0/O, 1/I/L). */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const newInviteCode = () =>
  Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

let fixedClock: Date | null = null;
export const clock = () => fixedClock ?? new Date();

/** Records created after this moment are treated as a double tap or a retry, not a second entry. */
export const justNow = () => new Date(clock().getTime() - 60_000);
/** Tests only. */
export function setClock(at: Date | null) {
  fixedClock = at;
}
