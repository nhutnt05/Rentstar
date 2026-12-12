// GET /api/oracle — per currency: price the vault uses vs Reflector MAINNET (docs/03 §2, §5).
import { connection } from "next/server";
import { getOracleSnapshot } from "@rentstar/scripts/relayer";
import { errorResponse, json } from "@/server/json";

export async function GET() {
  await connection();
  try {
    return json({ rows: await getOracleSnapshot() });
  } catch (e) {
    return errorResponse(e);
  }
}
