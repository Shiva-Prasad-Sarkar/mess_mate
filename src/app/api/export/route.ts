import { requireActive, withMess } from "@/server/ctx";
import { getReport } from "@/server/services/money";
import { getCurrentMessId, getUser } from "@/server/session";
import { summaryCsv } from "@/server/summary";
import { AppError } from "@/server/util";

export async function GET(request: Request) {
  const user = await getUser();
  const messId = user && (await getCurrentMessId(user.id));
  if (!user || !messId) return new Response("Please log in", { status: 401 });
  const query = new URL(request.url).searchParams;
  const wanted = {
    period: query.get("p") ?? undefined,
    from: query.get("from") ?? undefined,
    to: query.get("to") ?? undefined,
  };
  const report = await withMess(user.id, messId, async (ctx) => {
    requireActive(ctx);
    return getReport(ctx, wanted);
  }).catch((error) => (error instanceof AppError ? null : Promise.reject(error)));
  if (!report) return new Response("Not allowed", { status: 403 });
  return new Response(summaryCsv(report), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="messmate-${report.from}-to-${report.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
