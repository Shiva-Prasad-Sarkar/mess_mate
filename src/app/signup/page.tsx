import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForms";
import { PublicShell, safeNext } from "@/components/PublicShell";
import { getUser } from "@/server/session";

export const metadata: Metadata = { title: "Create account" };
export const dynamic = "force-dynamic";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const raw = (await searchParams).next;
  const next = raw ? safeNext(raw) : "/start";
  if (await getUser()) redirect(next);
  return (
    <PublicShell title="Create your account" subtitle="One account per person. No email needed: a phone number works.">
      <AuthForm mode="signup" next={next} />
    </PublicShell>
  );
}
