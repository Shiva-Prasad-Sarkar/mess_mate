import type { Metadata } from "next";
import Link from "next/link";
import { PublicShell } from "@/components/PublicShell";
import { JoinByCode } from "@/components/StartForm";
import { logoutAction } from "@/server/actions";
import { getMemberships, requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Get started" };
export const dynamic = "force-dynamic";

export default async function StartPage() {
  const user = await requireUser();
  const memberships = await getMemberships(user.id);
  return (
    <PublicShell title={`Hi ${user.name}`} subtitle="Start a new mess, or join one you were invited to.">
      <div className="space-y-4">
        <section className="card space-y-3">
          <h2 className="card-title">Join with a code</h2>
          <p className="muted">Ask a mess mate for the invite code, or scan their QR code with your camera.</p>
          <JoinByCode />
        </section>
        <section className="card space-y-3">
          <h2 className="card-title">Set up a new mess</h2>
          <p className="muted">You will be the admin. It takes about three minutes.</p>
          <Link href="/setup" className="btn btn-primary w-full">
            Create a mess
          </Link>
        </section>
        {memberships.length > 0 && (
          <Link href="/home" className="btn btn-soft w-full">
            Back to {memberships[0].name}
          </Link>
        )}
        <form action={logoutAction.bind(null, undefined)}>
          <button className="btn btn-soft w-full">Log out</button>
        </form>
      </div>
    </PublicShell>
  );
}
