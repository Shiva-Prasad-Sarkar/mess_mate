"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { getDb } from "@/db";
import * as auth from "./auth";
import { requireActive, withMess, type Ctx } from "./ctx";
import { getVapidKeys } from "./push";
import { setDateDuty, saveWeeklyDuty } from "./services/duty";
import * as feed from "./services/feed";
import * as meals from "./services/meals";
import * as menu from "./services/menu";
import * as menuVotes from "./services/menuVotes";
import * as mess from "./services/mess";
import * as money from "./services/money";
import {
  clearCookies,
  getCurrentMessId,
  getSessionToken,
  getUser,
  setMessCookie,
  setSessionCookie,
} from "./session";
import { AppError, fail } from "./util";

export type ActionResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

async function guard<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AppError) return { ok: false, error: error.message };
    console.error(error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

async function signedIn() {
  const user = await getUser();
  if (!user) fail("Please log in again");
  return user;
}

function inMess<T>(fn: (ctx: Ctx) => Promise<T>): Promise<ActionResult<T>> {
  return guard(async () => {
    const user = await signedIn();
    const messId = await getCurrentMessId(user.id);
    if (!messId) fail("Join or create a mess first");
    // Everything that comes through here changes the mess, so someone who has left can do none of it.
    const data = await withMess(user.id, messId, async (ctx) => {
      requireActive(ctx);
      return fn(ctx);
    });
    revalidatePath("/", "layout");
    return data;
  });
}

// Accounts

export async function signupAction(input: { name: string; login: string; password: string }) {
  return guard(async () => {
    const db = await getDb();
    const user = await auth.createUser(db, input);
    await setSessionCookie(await auth.createSession(db, user.id));
  });
}

export async function loginAction(input: { login: string; password: string }) {
  return guard(async () => {
    const db = await getDb();
    const user = await auth.authenticate(db, String(input.login), String(input.password));
    await setSessionCookie(await auth.createSession(db, user.id));
  });
}

export async function logoutAction(endpoint?: string) {
  const user = await getUser();
  const token = await getSessionToken();
  // Stop notifications to this device once signed out.
  if (user && endpoint) await feed.removePushSubscription(user.id, endpoint);
  if (token) await auth.destroySession(await getDb(), token);
  await clearCookies();
  redirect("/login");
}

export async function changePasswordAction(input: { current: string; next: string }) {
  return guard(async () => {
    const user = await signedIn();
    await auth.changePassword(await getDb(), user.id, String(input.current), input.next, await getSessionToken());
  });
}

export async function resetPasswordAction(input: { token: string; password: string }) {
  return guard(async () => {
    const db = await getDb();
    const user = await auth.resetPassword(db, String(input.token), input.password);
    await setSessionCookie(await auth.createSession(db, user.id));
  });
}

// Mess

export async function createMessAction(input: mess.CreateMessInput) {
  return guard(async () => {
    const user = await signedIn();
    await setMessCookie(await mess.createMess(user.id, input));
  });
}

export async function joinMessAction(input: unknown) {
  return guard(async () => {
    const user = await signedIn();
    await setMessCookie(await mess.joinMess(user.id, input));
  });
}

export async function switchMessAction(messId: string) {
  await setMessCookie(String(messId));
  redirect("/home");
}

export async function addMemberAction(input: unknown) {
  return inMess((c) => mess.addMember(c, input));
}
export async function updateMemberAction(input: unknown) {
  return inMess((c) => mess.updateMember(c, input));
}
export async function setRoleAction(input: unknown) {
  return inMess((c) => mess.setRole(c, input));
}
export async function removeMemberAction(input: unknown) {
  return inMess((c) => mess.removeMember(c, input));
}
export async function restoreMemberAction(input: unknown) {
  return inMess((c) => mess.restoreMember(c, input));
}
export async function updateSettingsAction(input: unknown) {
  return inMess((c) => mess.updateSettings(c, input));
}
export async function regenerateInviteAction() {
  return inMess((c) => mess.regenerateInvite(c));
}
export async function setPeriodClosedAction(input: unknown) {
  return inMess((c) => mess.setPeriodClosed(c, input));
}
export async function setFinalDateAction(input: unknown) {
  return inMess((c) => mess.setFinalDate(c, input));
}
export async function createResetTokenAction(input: unknown) {
  return inMess((c) => mess.createResetToken(c, input));
}

// Meals

export async function setMealsAction(input: unknown) {
  return inMess((c) => meals.setMeals(c, input));
}
export async function correctMealAction(input: unknown) {
  return inMess((c) => meals.correctMeal(c, input));
}
export async function addGuestAction(input: unknown) {
  return inMess((c) => meals.addGuest(c, input));
}
export async function cancelGuestAction(input: unknown) {
  return inMess((c) => meals.cancelGuest(c, input));
}
export async function decideGuestAction(input: unknown) {
  return inMess((c) => meals.decideGuest(c, input));
}
export async function requestChangeAction(input: unknown) {
  return inMess((c) => meals.requestChange(c, input));
}
export async function decideRequestAction(input: unknown) {
  return inMess((c) => meals.decideRequest(c, input));
}
export async function cancelRequestAction(input: unknown) {
  return inMess((c) => meals.cancelRequest(c, input));
}
export async function fileComplaintAction(input: unknown) {
  return inMess((c) => meals.fileComplaint(c, input));
}
export async function decideComplaintAction(input: unknown) {
  return inMess((c) => meals.decideComplaint(c, input));
}
export async function announceMaidAction(input: unknown) {
  return inMess((c) => meals.announceMaid(c, input));
}
export async function setSlotCancelledAction(input: unknown) {
  return inMess((c) => meals.setSlotCancelled(c, input));
}
export async function announceAction(input: unknown) {
  return inMess((c) => meals.announce(c, input));
}

// Menu and market

export async function saveFoodAction(input: unknown) {
  return inMess((c) => menu.saveFood(c, input));
}
export async function archiveFoodAction(input: unknown) {
  return inMess((c) => menu.archiveFood(c, input));
}
export async function saveRoutineAction(input: unknown) {
  return inMess((c) => menu.saveRoutine(c, input));
}
export async function setDayMenuAction(input: unknown) {
  return inMess((c) => menu.setDayMenu(c, input));
}
export async function requestMenuAction(input: unknown) {
  return inMess((c) => menuVotes.requestMenu(c, input));
}
export async function voteMenuAction(input: unknown) {
  return inMess((c) => menuVotes.voteMenu(c, input));
}
export async function withdrawMenuAction(input: unknown) {
  return inMess((c) => menuVotes.withdrawMenu(c, input));
}
export async function saveWeeklyDutyAction(input: unknown) {
  return inMess((c) => saveWeeklyDuty(c, input));
}
export async function setDateDutyAction(input: unknown) {
  return inMess((c) => setDateDuty(c, input));
}

// Money

export async function addExpenseAction(input: unknown) {
  return inMess((c) => money.addExpense(c, input));
}
export async function updateExpenseAction(input: unknown) {
  return inMess((c) => money.updateExpense(c, input));
}
export async function deleteExpenseAction(input: unknown) {
  return inMess((c) => money.deleteExpense(c, input));
}
export async function addPaymentAction(input: unknown) {
  return inMess((c) => money.addPayment(c, input));
}
export async function deletePaymentAction(input: unknown) {
  return inMess((c) => money.deletePayment(c, input));
}

// Notifications

export async function markNotificationsReadAction() {
  return guard(async () => {
    await feed.markAllRead((await signedIn()).id);
    revalidatePath("/", "layout");
  });
}
export async function getPushKeyAction() {
  return guard(async () => {
    await signedIn();
    return (await getVapidKeys(await getDb())).publicKey;
  });
}
export async function savePushAction(input: unknown) {
  return guard(async () => feed.savePushSubscription((await signedIn()).id, input));
}
export async function removePushAction(endpoint: string) {
  return guard(async () => feed.removePushSubscription((await signedIn()).id, String(endpoint)));
}
