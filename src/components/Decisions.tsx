"use client";

import { useState } from "react";
import { decideComplaintAction, decideGuestAction, decideRequestAction } from "@/server/actions";
import { useAction } from "./ui";

export type PendingItem = {
  kind: "request" | "guest" | "complaint";
  id: string;
  title: string;
  detail: string;
};

/** Cards with Approve / Reject for late requests, late guests and complaints. */
export function Decisions({ items }: { items: PendingItem[] }) {
  const { run, pending } = useAction();
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (!items.length) return null;

  const decide = (item: PendingItem, approve: boolean) => {
    const note = notes[item.id] ?? "";
    run(
      () =>
        item.kind === "complaint"
          ? decideComplaintAction({ id: item.id, accept: approve, response: note })
          : item.kind === "guest"
            ? decideGuestAction({ id: item.id, approve, note })
            : decideRequestAction({ id: item.id, approve, note }),
      { success: approve ? "Approved" : "Rejected" },
    );
  };

  return (
    <section className="card border-amber-300 dark:border-amber-800">
      <h2 className="card-title">Waiting for your decision ({items.length})</h2>
      <ul className="list">
        {items.map((item) => (
          <li key={item.id} className="space-y-2 py-3">
            <div>
              <p className="font-semibold">{item.title}</p>
              <p className="muted">{item.detail}</p>
            </div>
            <input
              className="input py-1.5 text-sm"
              placeholder="Reply (optional), e.g. food already cooked"
              aria-label={`Reply to ${item.title}`}
              maxLength={300}
              value={notes[item.id] ?? ""}
              onChange={(e) => setNotes({ ...notes, [item.id]: e.target.value })}
            />
            <div className="flex gap-2">
              <button type="button" className="btn btn-primary btn-sm flex-1" disabled={pending} onClick={() => decide(item, true)}>
                {item.kind === "complaint" ? "Accept: do not count it" : "Approve"}
              </button>
              <button type="button" className="btn btn-danger btn-sm flex-1" disabled={pending} onClick={() => decide(item, false)}>
                Reject
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
