/** Turns records into the plain text lines shown on screen. */
import { formatUnits } from "@/lib/meals";
import { formatDay, formatTime, relativeDay } from "@/lib/time";
import type { PendingItem } from "@/components/Decisions";
import type { VoteItem } from "@/components/votes";
import { listMembers, type Ctx } from "./ctx";
import { getPending } from "./services/meals";
import type { MenuRequestInfo } from "./services/menuVotes";

export async function memberNames(ctx: Ctx): Promise<Map<string, string>> {
  return new Map((await listMembers(ctx)).map((m) => [m.id, m.name]));
}

const lower = (word: string) => word.replace(/^(Today|Tomorrow|Yesterday)$/, (w) => w.toLowerCase());

export function voteItem(ctx: Ctx, r: MenuRequestInfo): VoteItem {
  const [day, time] = r.closes.split(" ");
  return {
    id: r.id,
    meal: `${ctx.mess.slots[r.slot].label}, ${lower(relativeDay(r.date, ctx.now.date))}`,
    by: r.by,
    mine: r.mine,
    food: r.food,
    units: r.units === null ? null : formatUnits(r.units),
    current: r.current,
    note: r.note,
    yes: r.yes,
    no: r.no,
    needed: r.needed,
    voters: r.voters,
    myVote: r.myVote,
    canVote: r.canVote,
    decides: r.decides,
    closes: `${formatTime(time)} ${lower(relativeDay(day, ctx.now.date))}`,
  };
}

export async function pendingItems(ctx: Ctx): Promise<PendingItem[]> {
  const pending = await getPending(ctx);
  const names = await memberNames(ctx);
  const when = (r: { date: string; slot: keyof typeof ctx.mess.slots }) => `${ctx.mess.slots[r.slot].label}, ${formatDay(r.date)}`;
  return [
    ...pending.requests.map((r) => ({
      kind: "request" as const,
      id: r.id,
      title: `${names.get(r.memberId)} wants to turn ${r.wantEat ? "ON" : "OFF"} a meal`,
      detail: `${when(r)}${r.reason ? ` · "${r.reason}"` : ""}`,
    })),
    ...pending.guests.map((g) => ({
      kind: "guest" as const,
      id: g.id,
      title: `${names.get(g.memberId)} asks for ${g.count} guest meal${g.count > 1 ? "s" : ""}`,
      detail: `${when(g)}${g.note ? ` · "${g.note}"` : ""}`,
    })),
    ...pending.complaints.map((c) => ({
      kind: "complaint" as const,
      id: c.id,
      title: `${names.get(c.memberId)} did not get a meal`,
      detail: `${when(c)} · "${c.message}"`,
    })),
  ];
}
