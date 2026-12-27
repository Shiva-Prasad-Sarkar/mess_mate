"use client";

import { useState } from "react";
import type { Pattern, SlotsConfig } from "@/lib/meals";
import { addDays, formatDate } from "@/lib/time";
import {
  addMemberAction,
  createResetTokenAction,
  removeMemberAction,
  restoreMemberAction,
  setRoleAction,
  updateMemberAction,
} from "@/server/actions";
import { Icon } from "./Icon";
import { EVERY_MEAL, PatternEditor } from "./PatternEditor";
import { ConfirmButton, Field, Modal, ModalButton, useAction, useToast } from "./ui";

/** Dates the member screens need: the mess's first day, today and the last closed day. */
export type MemberDates = { today: string; startDate: string; closedThrough: string | null };

function MemberForm({
  member,
  slots,
  dates,
  onDone,
}: {
  member?: { id: string; name: string; pattern: Pattern };
  slots: SlotsConfig;
  dates?: MemberDates;
  onDone: () => void;
}) {
  const { run, pending } = useAction();
  const [name, setName] = useState(member?.name ?? "");
  const [pattern, setPattern] = useState<Pattern>(member?.pattern ?? EVERY_MEAL);
  // A new member normally starts today, or on the first meal day if that is still ahead.
  const firstDay = dates && (dates.today > dates.startDate ? dates.today : dates.startDate);
  const [joinedDate, setJoinedDate] = useState(firstDay ?? "");
  const earliest = dates && dates.closedThrough && dates.closedThrough >= dates.startDate ? addDays(dates.closedThrough, 1) : dates?.startDate;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => (member ? updateMemberAction({ memberId: member.id, name, pattern }) : addMemberAction({ name, pattern, joinedDate })), {
          success: "Saved",
          onDone,
        });
      }}
    >
      <Field label="Name">
        <input className="input" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      {!member && dates && (
        <Field
          label="Eating from"
          hint={joinedDate < dates.today ? "Their usual meals since that day are added, and they share the common costs from then." : undefined}
        >
          <input className="input" type="date" required min={earliest} max={addDays(firstDay!, 31)} value={joinedDate} onChange={(e) => setJoinedDate(e.target.value)} />
        </Field>
      )}
      <div>
        <span className="label">Usual meals</span>
        <PatternEditor slots={slots} value={pattern} onChange={setPattern} />
        <p className="muted mt-2 text-xs">Used for days where nothing was switched by hand. Past meals do not change.</p>
      </div>
      <button className="btn btn-primary w-full" disabled={pending}>
        Save
      </button>
    </form>
  );
}

export function AddMember({ slots, dates }: { slots: SlotsConfig; dates: MemberDates }) {
  return (
    <ModalButton
      title="Add a member"
      label={
        <>
          <Icon name="plus" className="size-5" />
          Add member
        </>
      }
      className="btn btn-primary w-full"
    >
      {(close) => <MemberForm slots={slots} dates={dates} onDone={close} />}
    </ModalButton>
  );
}

function RemoveForm({ member, dates, onDone }: { member: MemberCardData; dates: MemberDates; onDone: () => void }) {
  const { run, pending } = useAction();
  const [date, setDate] = useState(dates.today);
  const notStarted = member.joinedDate > dates.today;
  const earliest = dates.closedThrough && dates.closedThrough > member.joinedDate ? dates.closedThrough : member.joinedDate;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => removeMemberAction({ memberId: member.id, date: notStarted ? undefined : date }), { success: "Member removed", onDone });
      }}
    >
      {notStarted ? (
        <p className="muted">{member.name} has not started yet, so nothing will be counted for them.</p>
      ) : (
        <Field label="Last day in the mess" hint="Meals after this day are not counted. Their balance stays until it is settled.">
          <input className="input" type="date" required min={earliest} max={dates.today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      )}
      <button className="btn btn-danger w-full" disabled={pending}>
        Remove {member.name}
      </button>
    </form>
  );
}

export type MemberCardData = {
  id: string;
  name: string;
  role: "admin" | "member";
  joined: boolean;
  left: boolean;
  joinedDate: string;
  leftDate: string | null;
  pattern: Pattern;
  usual: string;
};

export function MemberCard({
  member,
  slots,
  meId,
  isAdmin,
  active,
  dates,
}: {
  member: MemberCardData;
  slots: SlotsConfig;
  dates: MemberDates;
  meId: string;
  isAdmin: boolean;
  active: boolean;
}) {
  const { run, pending } = useAction();
  const toast = useToast();
  const [link, setLink] = useState<string | null>(null);
  const mine = member.id === meId;

  return (
    <li className="py-3">
      <div className="row items-start">
        <div className="min-w-0">
          <p className="font-bold">
            {member.name}
            {mine && <span className="muted font-normal"> (you)</span>}
          </p>
          <p className="muted text-xs">{member.left ? `Left · last day ${formatDate(member.leftDate!)}` : member.usual}</p>
          {!member.left && member.joinedDate > dates.startDate && (
            <p className="muted text-xs">
              {member.joinedDate > dates.today ? "Starts" : "Since"} {formatDate(member.joinedDate)}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          {member.role === "admin" && <span className="badge badge-green">Admin</span>}
          {!member.joined && !member.left && <span className="badge badge-amber">Not joined yet</span>}
        </div>
      </div>

      {active && (isAdmin || mine) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {member.left ? (
            isAdmin && (
              <button type="button" className="btn btn-soft btn-sm" disabled={pending} onClick={() => run(() => restoreMemberAction({ memberId: member.id }), { success: "Member is back" })}>
                Bring back
              </button>
            )
          ) : (
            <>
              <ModalButton title={`Edit ${member.name}`} label="Usual meals" className="btn btn-soft btn-sm">
                {(close) => <MemberForm member={member} slots={slots} onDone={close} />}
              </ModalButton>
              {isAdmin && member.joined && !mine && (
                <ConfirmButton
                  className="btn btn-soft btn-sm"
                  disabled={pending}
                  onConfirm={() => run(() => setRoleAction({ memberId: member.id, role: member.role === "admin" ? "member" : "admin" }), { success: "Role updated" })}
                >
                  {member.role === "admin" ? "Remove admin" : "Make admin"}
                </ConfirmButton>
              )}
              {isAdmin && member.joined && !mine && (
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  disabled={pending}
                  onClick={() => run(() => createResetTokenAction({ memberId: member.id }), { onDone: (token) => setLink(`${location.origin}/reset/${token}`) })}
                >
                  Password reset
                </button>
              )}
              {isAdmin && !mine && (
                <ModalButton title={`Remove ${member.name}`} label="Remove" className="btn btn-danger btn-sm">
                  {(close) => <RemoveForm member={member} dates={dates} onDone={close} />}
                </ModalButton>
              )}
            </>
          )}
        </div>
      )}

      {link && (
        <Modal title="Password reset link" onClose={() => setLink(null)}>
          <p className="muted">Send this to {member.name} only. It works once, for 24 hours.</p>
          <p className="my-3 rounded-xl bg-stone-100 p-3 font-mono text-xs break-all dark:bg-stone-800">{link}</p>
          <button
            type="button"
            className="btn btn-primary w-full"
            onClick={() => navigator.clipboard.writeText(link).then(() => toast("Link copied"))}
          >
            Copy link
          </button>
        </Modal>
      )}
    </li>
  );
}
