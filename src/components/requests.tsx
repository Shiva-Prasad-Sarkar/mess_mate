"use client";

import { cancelGuestAction, cancelRequestAction } from "@/server/actions";
import { ComplaintForm, GuestForm, RequestForm, type SlotOption } from "./forms";
import { ConfirmButton, ModalButton, useAction } from "./ui";

export function NewRequestButtons({ today, slots }: { today: string; slots: SlotOption[] }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <ModalButton title="Ask for a late change" label="Late change">
        {(close) => <RequestForm date={today} slots={slots} onDone={close} />}
      </ModalButton>
      <ModalButton title="Meal not received" label="Complaint">
        {(close) => <ComplaintForm date={today} slots={slots} today={today} onDone={close} />}
      </ModalButton>
      <ModalButton title="Guest meal" label="Guest meal">
        {(close) => <GuestForm date={today} slots={slots} today={today} onDone={close} />}
      </ModalButton>
    </div>
  );
}

export function Withdraw({ kind, id }: { kind: "request" | "guest"; id: string }) {
  const { run, pending } = useAction();
  return (
    <ConfirmButton
      disabled={pending}
      onConfirm={() => run(() => (kind === "request" ? cancelRequestAction({ id }) : cancelGuestAction({ id })), { success: "Cancelled" })}
    >
      Cancel
    </ConfirmButton>
  );
}
