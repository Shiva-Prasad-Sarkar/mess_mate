"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { loginAction, resetPasswordAction, signupAction } from "@/server/actions";
import { Field, useAction } from "./ui";

export function AuthForm({ mode, next }: { mode: "login" | "signup"; next: string }) {
  const { run, pending } = useAction();
  const router = useRouter();
  const [form, setForm] = useState({ name: "", login: "", password: "" });
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: e.target.value });
  const signup = mode === "signup";

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => (signup ? signupAction(form) : loginAction(form)), { onDone: () => router.replace(next) });
      }}
    >
      {signup && (
        <Field label="Your name">
          <input className="input" required maxLength={40} autoComplete="name" value={form.name} onChange={set("name")} />
        </Field>
      )}
      <Field label="Phone number or email">
        <input className="input" required autoComplete="username" value={form.login} onChange={set("login")} placeholder="01XXXXXXXXX" />
      </Field>
      <Field label="Password" hint={signup ? "At least 6 characters" : undefined}>
        <input
          className="input"
          type="password"
          required
          minLength={signup ? 6 : undefined}
          autoComplete={signup ? "new-password" : "current-password"}
          value={form.password}
          onChange={set("password")}
        />
      </Field>
      <button className="btn btn-primary w-full py-3 text-base" disabled={pending}>
        {pending ? "Please wait…" : signup ? "Create account" : "Log in"}
      </button>
      <p className="muted text-center">
        {signup ? "Already have an account? " : "New here? "}
        <Link className="font-semibold text-emerald-700 dark:text-emerald-400" href={`${signup ? "/login" : "/signup"}?next=${encodeURIComponent(next)}`}>
          {signup ? "Log in" : "Create an account"}
        </Link>
      </p>
      {!signup && <p className="muted text-center text-xs">Forgot your password? Ask your mess admin for a reset link.</p>}
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const { run, pending } = useAction();
  const router = useRouter();
  const [password, setPassword] = useState("");
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => resetPasswordAction({ token, password }), {
          success: "Password changed",
          onDone: () => router.replace("/home"),
        });
      }}
    >
      <Field label="New password" hint="At least 6 characters">
        <input className="input" type="password" required minLength={6} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <button className="btn btn-primary w-full" disabled={pending}>
        Save new password
      </button>
    </form>
  );
}
