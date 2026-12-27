import type { Metadata } from "next";
import { FoodCard, MarketCard, RoutineCard } from "@/components/menu";
import { enabledSlots, formatUnits } from "@/lib/meals";
import { addDays, dateRange, weekdayOf } from "@/lib/time";
import { isActive, isAdmin, listMembers } from "@/server/ctx";
import { loadMenuData } from "@/server/finalize";
import { loadDuty } from "@/server/services/duty";
import { inCurrentMess } from "@/server/session";

export const metadata: Metadata = { title: "Menu and market" };

export default async function MenuPage() {
  const view = await inCurrentMess(async (ctx) => {
    const { foodMap, routineMap } = await loadMenuData(ctx.db, ctx.mess.id);
    const duty = await loadDuty(ctx);
    return {
      todayWeekday: weekdayOf(ctx.now.date),
      meId: ctx.me.id,
      admin: isAdmin(ctx),
      active: isActive(ctx),
      slots: enabledSlots(ctx.mess.slots).map((key) => ({ key, label: ctx.mess.slots[key].label })),
      foods: [...foodMap.values()]
        .filter((f) => !f.archived)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.name.localeCompare(b.name))
        .map((f) => ({ id: f.id, name: f.name, units: formatUnits(f.units) })),
      routine: Object.fromEntries(routineMap),
      weekly: Object.fromEntries(duty.weeklyMap),
      upcoming: dateRange(ctx.now.date, addDays(ctx.now.date, 13)).map((date) => ({
        date,
        memberId: duty.on(date),
        swapped: duty.isSwapped(date),
      })),
      members: (await listMembers(ctx)).map((m) => ({ id: m.id, name: m.name, left: !!m.leftDate, joined: m.joinedDate, leftOn: m.leftDate })),
    };
  });

  return (
    <>
      <p className="muted">
        To change the menu of just one day, open that day on the Today screen. That day's market person can change it;
        everyone else can ask, and it changes if most members agree.
      </p>
      <RoutineCard slots={view.slots} foods={view.foods} routine={view.routine} todayWeekday={view.todayWeekday} isAdmin={view.admin} />
      <FoodCard foods={view.foods} isAdmin={view.admin} />
      <MarketCard weekly={view.weekly} upcoming={view.upcoming} members={view.members} meId={view.meId} isAdmin={view.admin} active={view.active} />
    </>
  );
}
