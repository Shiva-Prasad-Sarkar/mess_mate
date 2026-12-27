import { sendMarketReminders } from "@/server/reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Called once a day by Vercel (see vercel.json). Safe to call again: each mess is reminded once per day. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json({ sent: await sendMarketReminders() });
}
