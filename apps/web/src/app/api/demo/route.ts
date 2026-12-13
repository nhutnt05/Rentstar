// GET /api/demo — whether demo controls are on, the pool state (for the Pause/Unpause button) and the
// keeper address (the demo clock operator a sandbox owner signs set_demo_operator for).
import { connection } from "next/server";
import { poolPaused } from "@rentstar/scripts/demo";
import { demoEnabled } from "@/server/demo";
import { errorResponse, json } from "@/server/json";
import { keypair } from "@rentstar/scripts/lib/env";

export async function GET() {
  await connection();
  if (!demoEnabled()) return json({ enabled: false });
  try {
    return json({ enabled: true, poolPaused: await poolPaused(), keeper: keypair("keeper").publicKey() });
  } catch (e) {
    return errorResponse(e);
  }
}
