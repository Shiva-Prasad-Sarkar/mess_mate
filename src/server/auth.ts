import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db";
import { authAttempts, resetTokens, sessions, users, type User } from "@/db/schema";
import { AppError, clock, fail, newId, newToken, parse, sha256 } from "./util";

export const SESSION_DAYS = 60;
const MAX_ATTEMPTS = 8;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await derive(password, Buffer.from(salt, "base64"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Lower-cases emails; turns Bangladeshi phone numbers (+880 / 880 / 01…) into one form. */
export function normalizeLogin(raw: string): string {
  const value = raw.trim().toLowerCase();
  if (value.includes("@")) return value;
  const digits = value.replace(/[\s\-().]/g, "");
  if (/^\+?8801\d{9}$/.test(digits)) return "0" + digits.replace(/^\+?880/, "");
  return digits;
}

const loginSchema = z
  .string()
  .max(120)
  .transform(normalizeLogin)
  .refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || /^\+?\d{8,15}$/.test(v), "Enter a valid email or phone number");

export const passwordSchema = z.string().min(6, "Password needs at least 6 characters").max(200);
export const nameSchema = z.string().trim().min(1, "Name is required").max(40, "Name is too long");

const signupSchema = z.object({ name: nameSchema, login: loginSchema, password: passwordSchema });

export async function createUser(db: DB, input: unknown): Promise<User> {
  const data = parse(signupSchema, input);
  const [user] = await db
    .insert(users)
    .values({ id: newId(), name: data.name, login: data.login, passwordHash: await hashPassword(data.password) })
    .onConflictDoNothing({ target: users.login })
    .returning();
  if (!user) fail("An account with this email or phone already exists. Try logging in.");
  return user;
}

export async function authenticate(db: DB, login: string, password: string): Promise<User> {
  const key = normalizeLogin(String(login)).slice(0, 120);
  const now = clock();
  const [attempt] = await db.select().from(authAttempts).where(eq(authAttempts.key, key));
  const recent = attempt && now.getTime() - attempt.windowStart.getTime() < ATTEMPT_WINDOW_MS;
  if (recent && attempt.count >= MAX_ATTEMPTS) fail("Too many attempts. Please wait 15 minutes and try again.");

  const [user] = await db.select().from(users).where(eq(users.login, key));
  const ok = user ? await verifyPassword(String(password), user.passwordHash) : false;
  if (!ok) {
    const next = { count: recent ? attempt.count + 1 : 1, windowStart: recent ? attempt.windowStart : now };
    await db
      .insert(authAttempts)
      .values({ key, ...next })
      .onConflictDoUpdate({ target: authAttempts.key, set: next });
    throw new AppError("Wrong email/phone or password");
  }
  await db.delete(authAttempts).where(eq(authAttempts.key, key));
  return user;
}

export async function createSession(db: DB, userId: string): Promise<string> {
  const token = newToken();
  const expiresAt = new Date(clock().getTime() + SESSION_DAYS * 86_400_000);
  await db.delete(sessions).where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, clock())));
  await db.insert(sessions).values({ tokenHash: sha256(token), userId, expiresAt });
  return token;
}

export async function getSessionUser(db: DB, token: string): Promise<User | null> {
  const [row] = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, clock())));
  return row?.user ?? null;
}

export async function destroySession(db: DB, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

export async function changePassword(db: DB, userId: string, current: string, next: string, keepToken?: string) {
  const password = parse(passwordSchema, next);
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user || !(await verifyPassword(current, user.passwordHash))) fail("Current password is wrong");
  await db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, userId));
  // Sign out everywhere else.
  const all = await db.select().from(sessions).where(eq(sessions.userId, userId));
  for (const s of all) {
    if (!keepToken || s.tokenHash !== sha256(keepToken)) {
      await db.delete(sessions).where(eq(sessions.tokenHash, s.tokenHash));
    }
  }
}

export async function resetPassword(db: DB, token: string, next: string): Promise<User> {
  const password = parse(passwordSchema, next);
  const [row] = await db
    .delete(resetTokens)
    .where(and(eq(resetTokens.tokenHash, sha256(token)), gt(resetTokens.expiresAt, clock())))
    .returning();
  if (!row) fail("This reset link has expired or was already used. Ask your admin for a new one.");
  const [user] = await db
    .update(users)
    .set({ passwordHash: await hashPassword(password) })
    .where(eq(users.id, row.userId))
    .returning();
  await db.delete(sessions).where(eq(sessions.userId, row.userId));
  await db.delete(authAttempts).where(eq(authAttempts.key, user.login));
  return user;
}
