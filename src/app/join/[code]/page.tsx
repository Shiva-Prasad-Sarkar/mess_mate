import type { Metadata } from "next";
import Link from "next/link";
import { JoinForm } from "@/components/JoinForm";
import { PublicShell } from "@/components/PublicShell";
import { getInvite } from "@/server/services/mess";
import { getMemberships, getUser } from "@/server/session";

export const metadata: Metadata = { title: "Join a mess" };
export const dynamic = "force-dynamic";

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const invite = await getInvite(code);

  if (!invite) {
    return (
      <PublicShell title="Invite not found" subtitle="The code is wrong or has been replaced. Ask your mess mate for a new one.">
        <Link href="/start" className="btn btn-primary">
          Try another code
        </Link>
      </PublicShell>
    );
  }

  const user = await getUser();
  const title = `Join ${invite.messName}`;
  const subtitle = `${invite.memberCount} member${invite.memberCount === 1 ? "" : "s"} in this mess.`;

  if (!user) {
    const next = encodeURIComponent(`/join/${invite.code}`);
    return (
      <PublicShell title={title} subtitle={subtitle}>
        <div className="grid gap-3">
          <Link href={`/signup?next=${next}`} className="btn btn-primary py-3 text-base">
            Create an account to join
          </Link>
          <Link href={`/login?next=${next}`} className="btn btn-soft py-3 text-base">
            I already have an account
          </Link>
        </div>
      </PublicShell>
    );
  }

  const membership = (await getMemberships(user.id)).find((m) => m.messId === invite.messId);
  return (
    <PublicShell title={title} subtitle={subtitle}>
      {membership?.leftDate ? (
        <p>You are no longer in this mess. Ask an admin to bring you back from the Members screen.</p>
      ) : membership ? (
        <div className="space-y-3">
          <p>You are already a member of this mess.</p>
          <Link href="/home" className="btn btn-primary">
            Open the app
          </Link>
        </div>
      ) : (
        <JoinForm code={invite.code} slots={invite.slots} unclaimed={invite.unclaimed} userName={user.name} />
      )}
    </PublicShell>
  );
}
