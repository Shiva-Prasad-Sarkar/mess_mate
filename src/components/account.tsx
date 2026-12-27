"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  changePasswordAction,
  getPushKeyAction,
  logoutAction,
  markNotificationsReadAction,
  regenerateInviteAction,
  removeMemberAction,
  removePushAction,
  savePushAction,
  setFinalDateAction,
  updateSettingsAction,
} from "@/server/actions";
import type { SlotsConfig } from "@/lib/meals";
import { MAX_PERIOD_DAYS } from "@/lib/periods";
import { addDays, formatDate, formatRange } from "@/lib/time";
import { fromDrafts, SlotFields, toDrafts } from "./SlotFields";
import { ConfirmButton, Field, useAction, useToast } from "./ui";

async function currentSubscription() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

function keyBytes(base64url: string) {
  const padded = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

/** Turns phone notifications on or off for this device. */
export function PushToggle() {
  const toast = useToast();
  const [state, setState] = useState<"loading" | "unsupported" | "off" | "on" | "blocked">("loading");

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setState("unsupported");
      return;
    }
    if (Notification.permission === "denied") setState("blocked");
    else currentSubscription().then((s) => setState(s ? "on" : "off"), () => setState("off"));
  }, []);

  const enable = async () => {
    setState("loading");
    try {
      if ((await Notification.requestPermission()) !== "granted") return setState("blocked");
      const key = await getPushKeyAction();
      if (!key.ok) throw new Error(key.error);
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.data) });
      const saved = await savePushAction(subscription.toJSON());
      if (!saved.ok) {
        await subscription.unsubscribe();
        throw new Error(saved.error);
      }
      setState("on");
      toast("Notifications are on for this device");
    } catch (error) {
      setState("off");
      toast(error instanceof Error && error.message ? error.message : "Could not turn on notifications", true);
    }
  };

  const disable = async () => {
    const subscription = await currentSubscription();
    if (subscription) {
      await removePushAction(subscription.endpoint);
      await subscription.unsubscribe();
    }
    setState("off");
  };

  return (
    <section className="card space-y-2">
      <h2 className="card-title">Phone notifications</h2>
      <p className="muted">Maid absent, menu changes, guests, requests and expenses, even when the app is closed.</p>
      {state === "on" && (
        <button type="button" className="btn btn-soft w-full" onClick={disable}>
          Turn off on this device
        </button>
      )}
      {(state === "off" || state === "loading") && (
        <button type="button" className="btn btn-primary w-full" disabled={state === "loading"} onClick={enable}>
          Turn on notifications
        </button>
      )}
      {state === "blocked" && <p className="text-sm text-amber-700 dark:text-amber-400">Notifications are blocked. Allow them in your browser settings, then reload.</p>}
      {state === "unsupported" && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          This browser cannot do notifications yet. On iPhone: open in Safari, tap Share, choose “Add to Home Screen”, then open MessMate from there.
        </p>
      )}
    </section>
  );
}

export function LogoutButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-danger w-full"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const subscription = await currentSubscription().catch(() => null);
        await subscription?.unsubscribe().catch(() => {});
        await logoutAction(subscription?.endpoint);
      }}
    >
      Log out
    </button>
  );
}

export function PasswordForm() {
  const { run, pending } = useAction();
  const [form, setForm] = useState({ current: "", next: "" });
  return (
    <form
      className="card space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => changePasswordAction(form), { success: "Password changed", onDone: () => setForm({ current: "", next: "" }) });
      }}
    >
      <h2 className="card-title">Change password</h2>
      <Field label="Current password">
        <input className="input" type="password" required autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
      </Field>
      <Field label="New password">
        <input className="input" type="password" required minLength={6} autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
      </Field>
      <button className="btn btn-soft w-full" disabled={pending}>
        Save password
      </button>
    </form>
  );
}

export function SettingsForm({ name, currency, slots, isAdmin }: { name: string; currency: string; slots: SlotsConfig; isAdmin: boolean }) {
  const { run, pending } = useAction();
  const [form, setForm] = useState({ name, currency });
  const [drafts, setDrafts] = useState(() => toDrafts(slots));
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateSettingsAction({ ...form, slots: fromDrafts(drafts) }), { success: "Settings saved" });
      }}
    >
      <div className="card grid grid-cols-3 gap-2">
        <div className="col-span-2">
          <Field label="Mess name">
            <input className="input" disabled={!isAdmin} required maxLength={50} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
        </div>
        <Field label="Currency">
          <input className="input" disabled={!isAdmin} required maxLength={4} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} />
        </Field>
      </div>
      <div className="card space-y-3">
        <h2 className="card-title">Meals and cutoff times</h2>
        <SlotFields value={drafts} onChange={setDrafts} disabled={!isAdmin} />
      </div>
      {isAdmin ? (
        <button className="btn btn-primary w-full py-3" disabled={pending}>
          Save settings
        </button>
      ) : (
        <p className="muted text-center">Only an admin can change these.</p>
      )}
    </form>
  );
}

/** When the running calculation ends. Calculations for any other date are always on the Money screen. */
export function FinalDateCard({
  start,
  end,
  closeDay,
  today,
  isAdmin,
}: {
  start: string;
  end: string;
  closeDay: number | null;
  today: string;
  isAdmin: boolean;
}) {
  const { run, pending } = useAction();
  const [choice, setChoice] = useState<"month" | "date">(closeDay === null ? "month" : "date");
  const [date, setDate] = useState(end);
  return (
    <form
      className="card space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setFinalDateAction({ date: choice === "month" ? null : date }), { success: "Final calculation date saved" });
      }}
    >
      <h2 className="card-title">Final calculation</h2>
      <p className="muted">
        Current calculation: {formatRange(start, end)}. {closeDay === null ? "It ends with the month." : `It repeats every month on day ${closeDay}.`}
      </p>
      {isAdmin && (
        <>
          <label className="choice">
            <input type="radio" name="final" className="mt-0.5 size-4 accent-emerald-700" checked={choice === "month"} onChange={() => setChoice("month")} />
            <b>At the end of every month</b>
          </label>
          <label className="choice">
            <input type="radio" name="final" className="mt-0.5 size-4 accent-emerald-700" checked={choice === "date"} onChange={() => setChoice("date")} />
            <span>
              <b>On a date I choose</b>
              <span className="muted block text-xs">After that, every month on the same day.</span>
            </span>
          </label>
          {choice === "date" && (
            <Field label="Final calculation date">
              <input className="input" type="date" required min={start} max={addDays(today > start ? today : start, MAX_PERIOD_DAYS)} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          )}
          {choice === "date" && date < today && (
            <p className="notice">{formatDate(date)} has passed, so the running calculation is finished as soon as you save.</p>
          )}
          <button className="btn btn-primary w-full" disabled={pending}>
            Save
          </button>
        </>
      )}
    </form>
  );
}

export function LeaveMess({ memberId }: { memberId: string }) {
  const { run, pending } = useAction();
  return (
    <ConfirmButton
      className="btn btn-danger w-full"
      disabled={pending}
      confirmLabel="Tap again to leave the mess"
      onConfirm={() => run(() => removeMemberAction({ memberId }), { success: "You have left the mess" })}
    >
      Leave this mess
    </ConfirmButton>
  );
}

export function InviteActions({ link, code, messName, isAdmin }: { link: string; code: string; messName: string; isAdmin: boolean }) {
  const toast = useToast();
  const { run, pending } = useAction();
  const text = `Join "${messName}" on MessMate: ${link} (code ${code})`;
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="btn btn-primary w-full py-3"
        onClick={async () => {
          try {
            if (navigator.share) await navigator.share({ title: "MessMate invite", text });
            else {
              await navigator.clipboard.writeText(text);
              toast("Invite copied");
            }
          } catch {
            // Share sheet closed.
          }
        }}
      >
        Share invite
      </button>
      <button type="button" className="btn btn-soft w-full" onClick={() => navigator.clipboard.writeText(link).then(() => toast("Link copied"))}>
        Copy link
      </button>
      {isAdmin && (
        <ConfirmButton
          className="btn btn-soft w-full"
          disabled={pending}
          confirmLabel="Old code will stop working. Tap again."
          onConfirm={() => run(() => regenerateInviteAction(), { success: "New code created" })}
        >
          Make a new code
        </ConfirmButton>
      )}
    </div>
  );
}

export function NotificationList({ items }: { items: { id: string; title: string; body: string | null; url: string; when: string; unread: boolean }[] }) {
  // Remember what was new on arrival, so it stays highlighted after being marked read.
  const [fresh] = useState(() => new Set(items.filter((i) => i.unread).map((i) => i.id)));
  useEffect(() => {
    if (fresh.size) void markNotificationsReadAction();
  }, [fresh]);
  return (
    <ul className="list">
      {items.map((n) => (
        <li key={n.id}>
          <Link href={n.url} className={`block py-3 ${fresh.has(n.id) ? "-mx-2 rounded-lg bg-emerald-50 px-2 dark:bg-emerald-950" : ""}`}>
            <p className="font-semibold">{n.title}</p>
            {n.body && <p className="text-sm break-words">{n.body}</p>}
            <p className="muted text-xs">{n.when}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
