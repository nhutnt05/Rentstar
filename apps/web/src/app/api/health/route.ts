// GET /api/health — liveness of the keeper and the relayer (Day 10 / P3), from the beats they write to
// logs/heartbeat-<service>.json after every pass. {keeper, relayer}: {status live|error|late|down, ageSecs,
// lastTs, note}. Same host only: a web server without access to that file reports both as "down".
import { connection } from "next/server";
import { ROOT } from "@rentstar/scripts/deployments";
import { healthOf, readBeats, SERVICES } from "@rentstar/scripts/lib/heartbeat";
import { errorResponse, json } from "@/server/json";

export async function GET() {
  await connection();
  try {
    const beats = readBeats(ROOT);
    const now = Date.now();
    return json(Object.fromEntries(SERVICES.map((s) => [s, healthOf(beats[s], now)])));
  } catch (e) {
    return errorResponse(e);
  }
}
