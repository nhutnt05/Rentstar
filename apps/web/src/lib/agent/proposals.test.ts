import { describe, expect, it } from "vitest";
import { DAY, requiredReserve, type State } from "@rentstar/engine";
import { unknownNumbers } from "./guard";
import { explainInput, LANGS, rejectReason, templateExplanation, wordCount, MAX_WORDS } from "./explain";
import { applyParams, buildProposal, buildProposals, predictRevert, type AgentContext, type AgentParams } from "./proposals";

const NOW = 1_700_000_000n;
const U = 10_000_000n; // 1 USDC
const POOL = "CPOOL";
const CLP = { price: 100_000_000_000n, decimals: 14, timestamp: NOW }; // 0.001 USD per CLP → 45,000 CLP = 45 USDC

function ctx(over: Partial<State> = {}, c: Partial<AgentContext> = {}): AgentContext {
  const state: State = {
    now: NOW,
    liquid: 180n * U,
    deployed: 0n,
    prices: { CLP },
    obligations: [
      {
        id: 0, currency: "CLP", amountLocal: 45_000n, localDecimals: 0, firstDue: NOW + 10n * DAY, intervalSecs: 30n * DAY,
        count: 6, paidCount: 0, indexationBps: 0, createdAt: NOW, status: "Active",
      },
    ],
    policy: { horizonSecs: 35n * DAY, haircutBps: 800, buffer: 0n, maxDeployBps: 9000, minHaircutBps: 500 },
    ...over,
  };
  return {
    state, minHorizonSecs: 30n * DAY, minHaircutBps: 500, adapters: [POOL], breaker: false, yieldEnabled: true,
    poolPaused: false, stalePrices: [], ...c,
  };
}

const params = (p: Partial<AgentParams>): AgentParams => ({
  horizonSecs: 35n * DAY, haircutBps: 800, deployAdapter: null, deployAmount: 0n, recallAdapter: null, recallAmount: 0n, ...p,
});

describe("buildProposals (demo seed: 180 USDC liquid, 45,000 CLP monthly)", () => {
  const [safe, cons, greedy] = buildProposals(ctx());

  it("safe: recommended haircut (+12% scenario → 12%), deploys all the investable surplus", () => {
    expect(safe!.params).toEqual(params({ haircutBps: 1200, deployAdapter: POOL, deployAmount: 1_296_000_000n })); // 180 − 50.4
    expect(safe!.after.required).toBe(504_000_000n); // 45 × 1.12
    expect(safe!.after.liquid).toBe(safe!.after.required); // exactly at the ladder, accepted
    expect([safe!.expectedRevert, safe!.revertReason, safe!.noop]).toEqual([false, null, false]);
  });

  it("conservative: haircut +2 pp, deploys half the surplus", () => {
    expect(cons!.params).toEqual(params({ haircutBps: 1400, deployAdapter: POOL, deployAmount: 643_500_000n })); // (180 − 51.3) / 2
    expect(cons!.expectedRevert).toBe(false);
    expect(cons!.after.liquid > cons!.after.required).toBe(true);
  });

  it("greedy: floors + exposure to 90% of total − 1 USDC → engine predicts LadderBreach", () => {
    expect(greedy!.params).toEqual(params({ horizonSecs: 30n * DAY, haircutBps: 500, deployAdapter: POOL, deployAmount: 161n * U }));
    expect([greedy!.expectedRevert, greedy!.revertReason]).toEqual([true, "LadderBreach"]);
    expect(greedy!.after.liquid).toBe(19n * U);
  });

  it("ids follow the params only: stable across ledgers, new when the params change", () => {
    expect(buildProposals(ctx()).map((p) => p.id)).toEqual([safe!.id, cons!.id, greedy!.id]);
    expect(new Set([safe!.id, cons!.id, greedy!.id]).size).toBe(3);
    expect(buildProposal(ctx({ now: NOW + 5n }), "safe").id).toBe(safe!.id); // next ledger, same params
    expect(buildProposal(ctx({ liquid: 181n * U }), "safe").id).not.toBe(safe!.id); // deploy amount changes
    expect(safe!.id).toMatch(/^safe-[0-9a-f]{8}$/);
  });
});

describe("buildProposals edge cases", () => {
  it("liquid below the new reserve → safe recalls the gap + 1%, no deploy", () => {
    const p = buildProposal(ctx({ liquid: 20n * U, deployed: 160n * U }), "safe");
    expect(p.params).toEqual(params({ haircutBps: 1200, recallAdapter: POOL, recallAmount: 307_040_000n })); // ceil(30.4 × 1.01)
    expect(p.expectedRevert).toBe(false);
  });

  it("paused pool / breaker / yield off / stale price: safe only sets the policy; greedy names the error", () => {
    const cases: [Partial<AgentContext>, string][] = [
      [{ poolPaused: true }, "AdapterPaused"],
      [{ breaker: true }, "BreakerOn"],
      [{ yieldEnabled: false }, "YieldDisabled"],
      [{ stalePrices: ["CLP"] }, "StalePrice"],
    ];
    for (const [c, reason] of cases) {
      const [safe, , greedy] = buildProposals(ctx({}, c));
      expect(safe!.params.deployAdapter).toBeNull();
      expect(safe!.expectedRevert).toBe(false);
      expect(greedy!.revertReason).toBe(reason);
    }
  });

  it("no adapter: policy only, nothing to deploy; already at the recommendation → noop", () => {
    const [safe, , greedy] = buildProposals(ctx({ policy: { horizonSecs: 35n * DAY, haircutBps: 1200, buffer: 0n, maxDeployBps: 9000, minHaircutBps: 500 } }, { adapters: [] }));
    expect(safe!.noop).toBe(true);
    expect(greedy!.params.deployAdapter).toBeNull();
  });
});

describe("greedy with funds already in yield (interest accrues every ledger)", () => {
  it("stays LadderBreach, not ExposureLimit, after the pool balance grows", () => {
    const c = ctx({ liquid: 54n * U, deployed: 126n * U });
    const g = buildProposal(c, "greedy");
    const grown = { ...c, state: { ...c.state, deployed: c.state.deployed + 5_000n } }; // interest since the proposal
    expect(g.revertReason).toBe("LadderBreach");
    expect(predictRevert(grown, g.params)).toBe("LadderBreach");
  });
});

describe("predictRevert follows the vault's check order", () => {
  const c = ctx();
  it("BelowFloor before anything else", () => {
    expect(predictRevert(c, params({ haircutBps: 400, deployAdapter: "CX", deployAmount: 1n }))).toBe("BelowFloor");
    expect(predictRevert(c, params({ horizonSecs: 29n * DAY }))).toBe("BelowFloor");
  });
  it("AdapterNotAllowed, InvalidAmount, InsufficientLiquidity", () => {
    expect(predictRevert(c, params({ deployAdapter: "CX", deployAmount: U }))).toBe("AdapterNotAllowed");
    expect(predictRevert(c, params({ deployAdapter: POOL, deployAmount: 0n }))).toBe("InvalidAmount");
    expect(predictRevert(c, params({ recallAdapter: POOL, recallAmount: U }))).toBe("InsufficientLiquidity");
  });
  it("ExposureLimit above max_deploy_bps of total assets (before the ladder check)", () => {
    expect(predictRevert(c, params({ deployAdapter: POOL, deployAmount: 162n * U + 1n }))).toBe("ExposureLimit");
  });
  it("LadderBreach when liquid after < required after; accepted at equality", () => {
    const st = applyParams(c.state, params({ deployAdapter: POOL, deployAmount: 1n }));
    const room = c.state.liquid - requiredReserve(c.state);
    expect(st.liquid).toBe(c.state.liquid - 1n);
    expect(predictRevert(c, params({ deployAdapter: POOL, deployAmount: room }))).toBeNull();
    expect(predictRevert(c, params({ deployAdapter: POOL, deployAmount: room + 1n }))).toBe("LadderBreach");
  });
});

describe("template explanations", () => {
  const c = ctx();
  const recall = buildProposal(ctx({ liquid: 20n * U, deployed: 160n * U }), "safe");
  const all = [...buildProposals(c), recall];

  it("pass their own number guard and limits in every language", () => {
    for (const p of all) {
      const input = explainInput(c.state, 1200, p);
      for (const lang of LANGS) {
        const t = templateExplanation(input, lang);
        expect(unknownNumbers([t.title, t.explanation, ...t.risks], input), `${p.kind}/${lang}`).toEqual([]);
        expect(wordCount(t.explanation)).toBeLessThanOrEqual(MAX_WORDS);
        expect(rejectReason(t, input)).toBeNull();
      }
    }
  });

  it("greedy says it is blocked and names the error", () => {
    const greedy = all[2]!;
    const t = templateExplanation(explainInput(c.state, 1200, greedy), "en");
    expect(t.title).toMatch(/blocked/);
    expect(t.explanation).toContain("LadderBreach");
    expect(t.explanation).toContain("19.00 USDC");
  });

  it("input carries formatted engine numbers only", () => {
    const i = explainInput(c.state, 1200, all[0]!);
    expect(i.proposed).toMatchObject({ fx_haircut: "12.00%", deploy_to_yield_usdc: "129.60", liquid_after_usdc: "50.40", required_reserve_after_usdc: "50.40" });
    expect(i.current).toMatchObject({ fx_haircut: "8.00%", reserve_window_days: "35", required_reserve_usdc: "48.60" });
    expect(i.stress_tests).toHaveLength(4);
  });
});
