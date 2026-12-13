// POST /api/demo/time {days: 1..60} | {to: "next-due"} — vault clock (keeper = demo operator) and
// pool clock (relayer = pool admin) move together. Monotonic: time never goes back.
// {vault?}: main (default; pool clock too), TR or a sandbox vault (own clock only, docs/10 §7).
import { demoTime } from "@rentstar/scripts/demo";
import { body, demoEnabled, demoVault, intIn, notFound } from "@/server/demo";
import { rateLimit } from "@/server/rateLimit";
import { errorResponse, json } from "@/server/json";

export async function POST(request: Request) {
  if (!demoEnabled()) return notFound();
  try {
    rateLimit(request, "demo");
    const b = await body(request);
    const target = b.to === "next-due" ? ({ to: "next-due" } as const) : { days: intIn(b.days, "days", 1, 60) };
    return json(await demoTime(target, demoVault(b.vault)));
  } catch (e) {
    return errorResponse(e);
  }
}
