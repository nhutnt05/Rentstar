// GET /api/activity?vault= — vault contract events (RPC getEvents) + keeper log (docs/04 Activity feed).
import { connection, type NextRequest } from "next/server";
import { readActivity } from "@/server/activity";
import { errorResponse, json } from "@/server/json";
import { resolveVault } from "@/server/vault";

export async function GET(request: NextRequest) {
  await connection();
  try {
    return json(await readActivity(resolveVault(request.nextUrl.searchParams.get("vault"))));
  } catch (e) {
    return errorResponse(e);
  }
}
