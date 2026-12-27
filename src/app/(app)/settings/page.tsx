import type { Metadata } from "next";
import { FinalDateCard, LeaveMess, SettingsForm } from "@/components/account";
import { listPeriods } from "@/lib/periods";
import { isActive, isAdmin } from "@/server/ctx";
import { inCurrentMess } from "@/server/session";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const view = await inCurrentMess(async (ctx) => ({
    name: ctx.mess.name,
    currency: ctx.mess.currency,
    timezone: ctx.mess.timezone,
    slots: ctx.mess.slots,
    admin: isAdmin(ctx),
    active: isActive(ctx),
    meId: ctx.me.id,
    today: ctx.now.date,
    period: listPeriods(ctx.mess).at(-1)!,
    closeDay: ctx.mess.closeDay,
  }));
  return (
    <>
      <h1 className="text-lg font-extrabold">Settings</h1>
      <FinalDateCard
        key={`${view.period.end}-${view.closeDay}`}
        start={view.period.start}
        end={view.period.end}
        closeDay={view.closeDay}
        today={view.today}
        isAdmin={view.admin}
      />
      <SettingsForm key={JSON.stringify(view.slots)} name={view.name} currency={view.currency} slots={view.slots} isAdmin={view.admin} />
      <p className="muted text-center text-xs">Times follow {view.timezone}.</p>
      {view.active && <LeaveMess memberId={view.meId} />}
    </>
  );
}
