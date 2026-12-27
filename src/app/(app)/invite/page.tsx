import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { InviteActions } from "@/components/account";
import { isAdmin } from "@/server/ctx";
import { inCurrentMess } from "@/server/session";

export const metadata: Metadata = { title: "Invite" };

export default async function InvitePage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const isNew = !!(await searchParams).new;
  const view = await inCurrentMess(async (ctx) => ({ code: ctx.mess.inviteCode, name: ctx.mess.name, admin: isAdmin(ctx) }));
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "http";
  const link = `${proto}://${host}/join/${view.code}`;
  const qr = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" });

  return (
    <>
      {isNew && (
        <div className="card border-emerald-400 bg-emerald-50 dark:bg-emerald-950">
          <p className="font-bold">Your mess is ready!</p>
          <p className="text-sm">Now let the others join. They scan the code, make an account and pick their name.</p>
        </div>
      )}
      <section className="card text-center">
        <h1 className="card-title">Invite to {view.name}</h1>
        <div className="mx-auto my-4 w-56 overflow-hidden rounded-2xl bg-white p-2" role="img" aria-label="QR code with the invite link" dangerouslySetInnerHTML={{ __html: qr }} />
        <p className="muted text-xs">Invite code</p>
        <p className="font-mono text-3xl font-extrabold tracking-[0.25em]" data-testid="invite-code">
          {view.code}
        </p>
        <p className="muted mt-2 text-xs break-all">{link}</p>
      </section>
      <InviteActions link={link} code={view.code} messName={view.name} isAdmin={view.admin} />
      <Link href="/home" className="btn btn-soft w-full">
        {isNew ? "Go to the app" : "Back"}
      </Link>
    </>
  );
}
