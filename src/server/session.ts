/** Cookie-based sessions for pages and server actions. */
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db";
import { members, messes } from "@/db/schema";
import { getSessionUser, SESSION_DAYS } from "./auth";
import { isActive, withMess, type Ctx } from "./ctx";

export const SESSION_COOKIE = "mm_session";
const MESS_COOKIE = "mm_mess";

async function cookieOptions() {
  const secure = (await headers()).get("x-forwarded-proto") === "https";
  return { httpOnly: true, sameSite: "lax" as const, secure, path: "/", maxAge: SESSION_DAYS * 86_400 };
}

export async function setSessionCookie(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, await cookieOptions());
}

export async function setMessCookie(messId: string) {
  (await cookies()).set(MESS_COOKIE, messId, await cookieOptions());
}

export async function getSessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function clearCookies() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(MESS_COOKIE);
}

export const getUser = cache(async () => {
  const token = await getSessionToken();
  return token ? getSessionUser(await getDb(), token) : null;
});

export async function requireUser() {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}

export const getMemberships = cache(async (userId: string) => {
  const db = await getDb();
  return db
    .select({ messId: messes.id, name: messes.name, leftDate: members.leftDate })
    .from(members)
    .innerJoin(messes, eq(messes.id, members.messId))
    .where(eq(members.userId, userId))
    .orderBy(members.createdAt);
});

export async function getCurrentMessId(userId: string): Promise<string | null> {
  const list = await getMemberships(userId);
  const wanted = (await cookies()).get(MESS_COOKIE)?.value;
  const found = list.find((m) => m.messId === wanted) ?? list.find((m) => !m.leftDate) ?? list[0];
  return found?.messId ?? null;
}

/** For pages: run a read inside the signed-in member's current mess. People who left only see /left. */
export async function inCurrentMess<T>(fn: (ctx: Ctx) => Promise<T>): Promise<T> {
  const user = await requireUser();
  const messId = await getCurrentMessId(user.id);
  if (!messId) redirect("/start");
  const result = await withMess(user.id, messId, async (ctx) => (isActive(ctx) ? { value: await fn(ctx) } : null));
  if (!result) redirect("/left");
  return result.value;
}
