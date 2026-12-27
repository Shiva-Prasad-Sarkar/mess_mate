"use client";

import { voteMenuAction, withdrawMenuAction } from "@/server/actions";
import { ConfirmButton, useAction } from "./ui";

export type VoteItem = {
  id: string;
  meal: string;
  by: string;
  mine: boolean;
  food: string;
  units: string | null;
  current: string;
  note: string | null;
  yes: number;
  no: number;
  needed: number;
  voters: number;
  myVote: boolean | null;
  canVote: boolean;
  /** My "agree" changes the menu straight away. */
  decides: boolean;
  closes: string;
};

const OUTCOME = { passed: "Menu changed", rejected: "Request rejected", open: "Your vote is saved" };

/** Menu changes people have asked for, with the vote buttons. */
export function MenuVotes({ items }: { items: VoteItem[] }) {
  const { run, pending } = useAction();
  if (!items.length) return null;

  const vote = (id: string, agree: boolean) =>
    run(() => voteMenuAction({ id, agree }), { success: (result) => OUTCOME[result as keyof typeof OUTCOME] });

  return (
    <section className="card border-amber-300 dark:border-amber-800">
      <h2 className="card-title">Menu requests ({items.length})</h2>
      <ul className="list">
        {items.map((item) => (
          <li key={item.id} className="space-y-2 py-3 last:pb-0">
            <div>
              <p className="font-semibold break-words">
                {item.meal}: {item.food}
                {item.units !== null && <span className="badge badge-gray ml-1">{item.units} meal</span>}
              </p>
              <p className="muted">
                {item.mine ? "You" : item.by} asked. Now on the menu: {item.current}.
              </p>
              {item.note && <p className="text-sm break-words">“{item.note}”</p>}
              <p className="text-sm">
                <b>{item.yes} agreed</b>
                {item.no > 0 && `, ${item.no} against`} · needs {item.needed} of {item.voters} members
              </p>
              <p className="muted text-xs">Voting ends at {item.closes}</p>
            </div>
            {item.mine && (
              <ConfirmButton disabled={pending} confirmLabel="Tap again to withdraw" onConfirm={() => run(() => withdrawMenuAction({ id: item.id }), { success: "Request withdrawn" })}>
                Withdraw
              </ConfirmButton>
            )}
            {item.canVote && (
              <div className="flex gap-2">
                <button type="button" aria-pressed={item.myVote === true} className={`btn btn-sm flex-1 ${item.myVote === true ? "btn-primary" : "btn-soft"}`} disabled={pending} onClick={() => vote(item.id, true)}>
                  {item.decides ? "Accept and change" : "Agree"}
                </button>
                <button type="button" aria-pressed={item.myVote === false} className={`btn btn-sm flex-1 ${item.myVote === false ? "btn-danger" : "btn-soft"}`} disabled={pending} onClick={() => vote(item.id, false)}>
                  No
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
