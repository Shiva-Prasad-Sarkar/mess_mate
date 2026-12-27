import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForms";
import { PublicShell, safeNext } from "@/components/PublicShell";
import { getUser } from "@/server/session";

export const metadata: Metadata = { title: "Log in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await getUser()) redirect(next);
  return (
    <PublicShell title="Welcome back">
      <AuthForm mode="login" next={next} />
    </PublicShell>
  );
}
