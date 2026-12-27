import type { Metadata } from "next";
import { ResetForm } from "@/components/AuthForms";
import { PublicShell } from "@/components/PublicShell";

export const metadata: Metadata = { title: "Reset password" };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <PublicShell title="Choose a new password">
      <ResetForm token={token} />
    </PublicShell>
  );
}
