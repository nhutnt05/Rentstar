// POST /api/demo/time {days: 1..60} | {to: "next-due"} — vault clock (keeper = demo operator) and
// pool clock (relayer = pool admin) move together. Monotonic: time never goes back.
import { demoTime } from "@rentstar/scripts/demo";
import { body, demoEnabled, intIn, notFound } from "@/server/demo";
import { errorResponse, json } from "@/server/json";

export async function POST(request: Request) {
  if (!demoEnabled()) return notFound();
  try {
    const b = await body(request);
    const target = b.to === "next-due" ? ({ to: "next-due" } as const) : { days: intIn(b.days, "days", 1, 60) };
    return json(await demoTime(target));
  } catch (e) {
    return errorResponse(e);
  }
}
