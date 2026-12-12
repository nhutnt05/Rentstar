// Stress row status (docs/04 stress panel, red/amber/green). Pure, tested.

export interface StressRowJson {
  scenario: number;
  name: string;
  requiredReserve: string;
  shortfall: string;
  runwayDays: number;
  firstShortDue?: string;
  recommendedHaircutBps: number;
}

export interface StressJson {
  vault: string;
  now: string;
  currentHaircutBps: number;
  recommendedHaircutBps: number;
  scenarios: StressRowJson[];
}

export type StressStatus = "ok" | "recall" | "short";

/**
 * short  (red):   still short after recalling everything recallable → the owner must top up.
 * recall (amber): covered, but only by recalling yield (required > liquid).
 * ok     (green): liquid alone covers the required reserve.
 */
export function stressStatus(row: Pick<StressRowJson, "requiredReserve" | "shortfall">, liquid: string | bigint): StressStatus {
  if (BigInt(row.shortfall) > 0n) return "short";
  return BigInt(row.requiredReserve) > BigInt(liquid) ? "recall" : "ok";
}

export const STATUS_LABEL: Record<StressStatus, { icon: string; label: string; cls: string }> = {
  ok: { icon: "✓", label: "Reserve covered", cls: "bg-covered/15 text-green-200" },
  recall: { icon: "↺", label: "Recall from yield", cls: "bg-risk/15 text-amber-200" },
  short: { icon: "✕", label: "Top-up needed", cls: "bg-short/15 text-red-200" },
};
