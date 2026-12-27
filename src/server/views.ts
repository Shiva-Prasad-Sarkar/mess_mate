/** Turns records into the plain text lines shown on screen. */
import { formatDay } from "@/lib/time";
import type { PendingItem } from "@/components/Decisions";
import { listMembers, type Ctx } from "./ctx";
import { getPending } from "./services/meals";

export async function memberNames(ctx: Ctx): Promise<Map<string, string>> {
  return new Map((await listMembers(ctx)).map((m) => [m.id, m.name]));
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
