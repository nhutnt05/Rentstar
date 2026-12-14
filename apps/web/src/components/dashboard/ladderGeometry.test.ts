import { describe, expect, it } from "vitest";
import type { LadderRowJson } from "@/lib/api";
import { barPath, DAY, layoutLadder, MAX_ROWS, niceStep } from "./ladderGeometry";

const NOW = 1_800_000_000;
const row = (i: number, due: number, usdc: bigint, coveredBy: LadderRowJson["coveredBy"] = "liquid"): LadderRowJson => ({
  id: 0, k: i, due: String(due), local: "45000", usdc: String(usdc), reserve: String(usdc), cumulative: "0", coveredBy,
  inHorizon: due <= NOW + 35 * DAY,
});
const monthly = (n: number) => Array.from({ length: n }, (_, i) => row(i, NOW + (10 + 30 * i) * DAY, 437_463_744n));
const opts = { now: String(NOW), horizonSecs: String(35 * DAY), buffer: "0", width: 720, height: 260 };

describe("niceStep", () => {
  it("1/2/5 steps, at most 4 per axis", () => {
    expect(niceStep(43.7)).toBe(20);
    expect(niceStep(180)).toBe(50);
    expect(niceStep(7)).toBe(2);
    expect(niceStep(0)).toBe(1);
  });
});

describe("barPath", () => {
  it("rounded top, square base", () => expect(barPath(10, 20, 24, 100)).toBe("M10,100V24Q10,20 14,20H30Q34,20 34,24V100Z"));
  it("no path for an empty bar", () => expect(barPath(0, 100, 24, 100)).toBe(""));
});

describe("layoutLadder", () => {
  it("places bars in time order inside the plot, with the window line at now + H", () => {
    const g = layoutLadder(monthly(6), opts);
    expect(g.bars).toHaveLength(6);
    const cxs = g.bars.map((b) => b.cx);
    expect([...cxs].sort((a, b) => a - b)).toEqual(cxs);
    expect(cxs[0]!).toBeGreaterThan(g.xNow);
    expect(g.xWindow).toBeGreaterThan(g.xNow);
    expect(g.xWindow).toBeGreaterThan(cxs[0]!); // first due (+10 d) is inside the 35-day window
    expect(g.xWindow).toBeLessThan(cxs[1]!); // second (+40 d) is not
    for (const b of g.bars) {
      expect(b.w).toBeLessThanOrEqual(24);
      expect(b.y + b.h).toBe(g.plot.bottom);
      expect(b.x).toBeGreaterThanOrEqual(g.plot.left);
      expect(b.x + b.w).toBeLessThanOrEqual(g.plot.right);
    }
    expect(g.yTicks.map((t) => t.value)).toEqual([0, 20, 40, 60]);
    expect(g.bufferY).toBeNull();
    expect(g.roomyLabels).toBe(true);
  });

  it("caps at 15 bars (3 paid + 12 upcoming) and drops to icon labels when crowded", () => {
    const g = layoutLadder(monthly(20), { ...opts, width: 480 });
    expect(g.bars).toHaveLength(MAX_ROWS);
    expect(g.roomyLabels).toBe(false);
  });

  it("draws the buffer band and puts same-day payments side by side with a gap", () => {
    const rows = [row(0, NOW + 10 * DAY, 400_000_000n), row(1, NOW + 10 * DAY, 200_000_000n)];
    const g = layoutLadder(rows, { ...opts, buffer: "50000000" });
    expect(g.bufferY).not.toBeNull();
    expect(g.bufferY!).toBeLessThan(g.plot.bottom);
    const [a, b] = g.bars;
    expect(b!.x - (a!.x + a!.w)).toBeCloseTo(2);
  });

  it("handles overdue rows (due before now)", () => {
    const g = layoutLadder([row(0, NOW - 2 * DAY, 400_000_000n, "short")], opts);
    expect(g.bars[0]!.cx).toBeLessThan(g.xNow);
    expect(g.bars[0]!.x).toBeGreaterThanOrEqual(g.plot.left);
  });

  it("empty ladder still lays out axes", () => {
    const g = layoutLadder([], opts);
    expect(g.bars).toEqual([]);
    expect(g.yTicks.length).toBeGreaterThan(1);
  });
  it("two leases due a day apart cluster side by side at full width instead of 4px slivers", () => {
    const rows = [0, 1, 2].flatMap((m) => [row(m, NOW + (10 + 30 * m) * DAY, 480_000_000n), { ...row(m, NOW + (11 + 30 * m) * DAY, 48_000_000n), id: 1 }]);
    const g = layoutLadder(rows, opts);
    for (const b of g.bars) expect(b.w).toBeGreaterThan(12);
    const [a, b] = g.bars.filter((x) => x.row.k === 0);
    expect(b!.x - (a!.x + a!.w)).toBeCloseTo(2); // 2px gap, earlier due on the left
    expect(a!.row.id).toBe(0);
  });
});
