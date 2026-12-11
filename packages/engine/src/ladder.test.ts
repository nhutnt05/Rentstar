import { describe, expect, it } from "vitest";
import {
  DAY, investable, ladder, recommendedHaircutBps, runway, SCENARIOS, stress,
  type Obligation, type ScenarioId, type State,
} from "./index.js";

const NOW = 1_700_000_000n;
const USDC = 10_000_000n;

// ---------- demo seed (docs/06 "Demo seed"), CLP price of 2026-12-08 from the docs table ----------
const CLP_DOC_PRICE = 97_214_165_191n; // 14 dp
const valentina: Obligation = {
  id: 0, currency: "CLP", amountLocal: 45_000n, localDecimals: 0, firstDue: NOW + 10n * DAY,
  intervalSecs: 30n * DAY, count: 6, paidCount: 0, indexationBps: 0, createdAt: NOW,
};
const seed: State = {
  now: NOW, liquid: 180n * USDC, deployed: 0n, obligations: [valentina],
  prices: { CLP: { price: CLP_DOC_PRICE, decimals: 14, timestamp: NOW } },
  policy: { horizonSecs: 35n * DAY, haircutBps: 800, buffer: 0n, maxDeployBps: 9000, minHaircutBps: 500 },
};

describe("demo seed (Valentina)", () => {
  it("matches the docs/06 numbers: month 43.75, reserve 47.25, excess 132.75", () => {
    const rows = ladder(seed, 35);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.usdc).toBe(437_463_744n); // 43.7463744 ≈ 43.75
    expect(rows[0]?.reserve).toBe(472_460_844n); // 47.2460844 ≈ 47.25
    expect(investable(seed)).toBe(180n * USDC - 472_460_844n); // 132.7539156 ≈ 132.75
  });

  it("snapshot: ladder, runway, investable, stress 1–4 at seed", () => {
    const out = {
      ladder: ladder(seed, 200),
      runway: runway(seed),
      investable: investable(seed),
      recommendedHaircutBps: recommendedHaircutBps(seed),
      stress: ([1, 2, 3, 4] as ScenarioId[]).map((s) => stress(seed, s)),
    };
    expect(out).toMatchSnapshot();
  });

  it("snapshot: after the agent deploys everything investable", () => {
    const st: State = { ...seed, liquid: seed.liquid - investable(seed), deployed: investable(seed) };
    const out = {
      ladder: ladder(st, 200),
      runway: runway(st),
      investable: investable(st),
      stress: ([1, 2, 3, 4] as ScenarioId[]).map((s) => stress(st, s)),
    };
    expect(out).toMatchSnapshot();
  });
});

// ---------- semantics ----------
describe("ladder", () => {
  it("sorts by due across obligations and covers liquid -> deployed -> short", () => {
    const a = { ...valentina, id: 0, amountLocal: 50_000n, firstDue: NOW + 20n * DAY, count: 1, intervalSecs: 0n };
    const b = { ...valentina, id: 1, amountLocal: 50_000n, firstDue: NOW + 5n * DAY, count: 3, intervalSecs: 7n * DAY };
    const price = { price: 100_000_000_000n, decimals: 14, timestamp: NOW }; // 50,000 CLP = 50 USDC
    const st: State = { ...seed, obligations: [a, b], prices: { CLP: price }, liquid: 60n * USDC, deployed: 50n * USDC };
    const rows = ladder(st, 30);
    expect(rows.map((r) => [r.id, r.k, (r.due - NOW) / DAY, r.cumulative / USDC, r.coveredBy])).toEqual([
      [1, 0, 5n, 50n, "liquid"],
      [1, 1, 12n, 100n, "deployed"],
      [1, 2, 19n, 150n, "short"],
      [0, 0, 20n, 200n, "short"],
    ]);
    expect(runway(st)).toEqual({ days: 19, firstShortDue: NOW + 19n * DAY });
    // a 14-day lock turns the day-12 payment short
    expect(ladder(st, 30, { deployedLockedUntil: NOW + 14n * DAY })[1]?.coveredBy).toBe("short");
  });

  it("runway runs to the last payment when fully funded; 0 with nothing scheduled", () => {
    expect(runway({ ...seed, liquid: 1000n * USDC })).toEqual({ days: 160 });
    expect(runway({ ...seed, obligations: [] })).toEqual({ days: 0 });
  });
});

describe("investable", () => {
  it("is capped by the exposure limit (contract check: (deployed + a)·10_000 <= total·maxDeployBps)", () => {
    const st: State = { ...seed, obligations: [], liquid: 100n * USDC, deployed: 0n };
    expect(investable(st)).toBe(90n * USDC);
    expect(investable({ ...st, liquid: 10n * USDC, deployed: 90n * USDC })).toBe(0n);
  });
  it("is never negative when the ladder is short", () => {
    expect(investable({ ...seed, liquid: USDC })).toBe(0n);
  });
});

describe("stress", () => {
  it("names scenarios 1–4", () => expect(Object.keys(SCENARIOS)).toEqual(["1", "2", "3", "4"]));

  it("+12% needs ~1200 bps; the recommendation respects the floor", () => {
    expect(recommendedHaircutBps(seed)).toBe(1200);
    const cheap = { ...seed, prices: {} as State["prices"], obligations: [] };
    expect(recommendedHaircutBps(cheap)).toBe(500); // nothing due: floor
  });

  it("scenario 3 counts deployed as unavailable", () => {
    const st: State = { ...seed, liquid: 40n * USDC, deployed: 140n * USDC };
    expect(stress(st, 1).shortfall).toBe(0n); // recallable deployed covers it
    expect(stress(st, 3).shortfall).toBe(stress(st, 3).requiredReserve - 40n * USDC);
  });
});
