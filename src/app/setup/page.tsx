import type { Metadata } from "next";
import { PublicShell } from "@/components/PublicShell";
import { SetupWizard } from "@/components/SetupWizard";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Create a mess" };
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const user = await requireUser();
  return (
    <PublicShell title="Set up your mess">
      <SetupWizard userName={user.name} />
    </PublicShell>
  );
}
