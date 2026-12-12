// GET /api/demo — whether demo controls are on, and the pool state (for the Pause/Unpause button).
import { connection } from "next/server";
import { poolPaused } from "@rentstar/scripts/demo";
import { demoEnabled } from "@/server/demo";
import { errorResponse, json } from "@/server/json";

export async function GET() {
  await connection();
  if (!demoEnabled()) return json({ enabled: false });
  try {
    return json({ enabled: true, poolPaused: await poolPaused() });
  } catch (e) {
    return errorResponse(e);
  }
}
