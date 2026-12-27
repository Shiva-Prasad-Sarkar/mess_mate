import type { Metadata } from "next";
import Link from "next/link";
import { LogoutButton, PasswordForm, PushToggle } from "@/components/account";
import { switchMessAction } from "@/server/actions";
import { getCurrentMessId, getMemberships, requireUser } from "@/server/session";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage() {
  const user = await requireUser();
  const memberships = await getMemberships(user.id);
  const current = await getCurrentMessId(user.id);
  return (
    <>
      <section className="card">
        <h1 className="card-title">{user.name}</h1>
        <p className="muted">{user.login}</p>
      </section>
      <section className="card space-y-2">
        <h2 className="card-title">My messes</h2>
        {memberships.map((m) => (
          <form key={m.messId} action={switchMessAction.bind(null, m.messId)} className="row">
            <span>
              {m.name} {m.leftDate && <span className="badge badge-gray">left</span>}
            </span>
            {m.messId === current ? <span className="badge badge-green">Open now</span> : <button className="btn btn-soft btn-sm">Switch</button>}
          </form>
        ))}
        <Link href="/start" className="btn btn-soft w-full">
          Join or create another
        </Link>
      </section>
      <PushToggle />
      <section className="card space-y-1 text-sm">
        <h2 className="card-title">Install on your phone</h2>
        <p>
          <b>Android (Chrome):</b> menu ⋮, then “Add to Home screen” or “Install app”.
        </p>
        <p>
          <b>iPhone (Safari):</b> Share button, then “Add to Home Screen”.
        </p>
      </section>
      <PasswordForm />
      <LogoutButton />
    </>
  );
}
