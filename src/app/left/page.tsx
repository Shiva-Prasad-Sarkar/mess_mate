import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/account";
import { PublicShell } from "@/components/PublicShell";
import { formatMoney } from "@/lib/money";
import { formatDay } from "@/lib/time";
import { switchMessAction } from "@/server/actions";
import { isActive, withMess } from "@/server/ctx";
import { getReport } from "@/server/services/money";
import { getCurrentMessId, getMemberships, requireUser } from "@/server/session";

export const metadata: Metadata = { title: "You left this mess" };
export const dynamic = "force-dynamic";

/** All that someone who left can still see: their own balance and who to settle it with. */
export default async function LeftPage() {
  const user = await requireUser();
  const messId = await getCurrentMessId(user.id);
  if (!messId) redirect("/start");

  const view = await withMess(user.id, messId, async (ctx) => {
    if (isActive(ctx)) return null;
    const report = await getReport(ctx);
    const name = (id: string) => report.rows.find((r) => r.memberId === id)?.name ?? "?";
    return {
      mess: ctx.mess.name,
      currency: ctx.mess.currency,
      leftDate: ctx.me.leftDate!,
      // Until the period they left in is over, new expenses still move the meal rate.
      provisional: ctx.me.leftDate! >= report.period.start,
      balance: report.rows.find((r) => r.memberId === ctx.me.id)?.closing ?? 0,
      transfers: report.transfers
        .filter((t) => t.fromId === ctx.me.id || t.toId === ctx.me.id)
        .map((t) => ({ paying: t.fromId === ctx.me.id, other: name(t.fromId === ctx.me.id ? t.toId : t.fromId), amount: t.amount })),
    };
  });
  if (!view) redirect("/home");

  const others = (await getMemberships(user.id)).filter((m) => m.messId !== messId);
  const money = (v: number) => formatMoney(v, view.currency);

  return (
    <PublicShell title={`You left ${view.mess}`} subtitle={`Your last day was ${formatDay(view.leftDate)}.`}>
      <div className="space-y-4">
        <section className="card text-center">
          <p className="muted">{view.balance < 0 ? "You still need to pay" : view.balance > 0 ? "You should receive" : "You are settled"}</p>
          <p className="text-3xl font-extrabold">{money(Math.abs(view.balance))}</p>
          {view.transfers.map((t) => (
            <p key={t.other} className="mt-1 text-sm">
              {t.paying ? `Pay ${t.other}` : `${t.other} pays you`} {money(t.amount)}
            </p>
          ))}
          {view.provisional && <p className="muted mt-2 text-sm">This can still change until the final calculation.</p>}
        </section>
        {others.map((m) => (
          <form key={m.messId} action={switchMessAction.bind(null, m.messId)}>
            <button className="btn btn-soft w-full">Open {m.name}</button>
          </form>
        ))}
        <Link href="/start" className="btn btn-primary w-full">
          Join or create another mess
        </Link>
        <LogoutButton />
      </div>
    </PublicShell>
  );
}
