"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Pattern, SlotsConfig } from "@/lib/meals";
import { joinMessAction } from "@/server/actions";
import { EVERY_MEAL, PatternEditor } from "./PatternEditor";
import { Field, useAction } from "./ui";

export function JoinForm({
  code,
  slots,
  unclaimed,
  userName,
}: {
  code: string;
  slots: SlotsConfig;
  unclaimed: { id: string; name: string }[];
  userName: string;
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const [choice, setChoice] = useState(unclaimed.length ? "" : "new");
  const [name, setName] = useState(userName);
  const [pattern, setPattern] = useState<Pattern>(EVERY_MEAL);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => joinMessAction(choice === "new" ? { code, name, pattern } : { code, claimId: choice }), {
          success: "Welcome to the mess",
          onDone: () => router.replace("/home"),
        });
      }}
    >
      {unclaimed.length > 0 && (
        <fieldset className="card space-y-2">
          <legend className="sr-only">Which member are you?</legend>
          <p className="font-bold">Which one are you?</p>
          {[...unclaimed, { id: "new", name: "I am not in this list" }].map((m) => (
            <label key={m.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-stone-200 p-3 has-checked:border-emerald-600 dark:border-stone-800">
              <input type="radio" name="who" value={m.id} checked={choice === m.id} onChange={() => setChoice(m.id)} className="accent-emerald-700" />
              <span className="font-semibold">{m.name}</span>
            </label>
          ))}
        </fieldset>
      )}
      {choice === "new" && (
        <div className="card space-y-3">
          <Field label="Your name">
            <input className="input" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div>
            <span className="label">Meals you usually eat</span>
            <PatternEditor slots={slots} value={pattern} onChange={setPattern} />
          </div>
        </div>
      )}
      <button className="btn btn-primary w-full py-3 text-base" disabled={!choice || pending}>
        {pending ? "Joining…" : "Join mess"}
      </button>
    </form>
  );
}
