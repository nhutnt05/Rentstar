// Reads a vault's on-chain state into the engine's State (docs/03 §1), with the same
// staleness-checked prices the vault uses (PriceAdapter.price).
import type { Obligation, PriceInfo, State } from "@rentstar/engine";
import { view } from "./chain.js";

interface ConfigView {
  price_adapter: string;
  horizon_secs: bigint;
  haircut_bps: number;
  buffer: bigint;
  max_deploy_bps: number;
  min_haircut_bps: number;
  min_horizon_secs: bigint;
  pay_lead_secs: bigint;
}

interface ObligationView {
  id: number;
  currency: string;
  amount_local: bigint;
  local_decimals: number;
  first_due: bigint;
  interval_secs: bigint;
  count: number;
  paid_count: number;
  indexation_bps: number;
  created_at: bigint;
  status: { tag: "Active" | "Completed" | "Cancelled" };
}

export async function readState(vault: string): Promise<{ state: State; config: ConfigView }> {
  const [config, now, obs, liquid, deployed] = await Promise.all([
    view<ConfigView>(vault, "config"),
    view<bigint>(vault, "now"),
    view<ObligationView[]>(vault, "obligations"),
    view<bigint>(vault, "liquid"),
    view<bigint>(vault, "deployed"),
  ]);
  const active = obs.filter((o) => o.status.tag === "Active");
  const currencies = [...new Set(active.map((o) => o.currency))];
  const prices = Object.fromEntries(
    await Promise.all(
      currencies.map(async (c) => [c, await view<PriceInfo>(config.price_adapter, "price", { currency: c })] as const),
    ),
  );
  const obligations = obs.map(
    (o): Obligation => ({
      id: o.id, currency: o.currency, amountLocal: o.amount_local, localDecimals: o.local_decimals,
      firstDue: o.first_due, intervalSecs: o.interval_secs, count: o.count, paidCount: o.paid_count,
      indexationBps: o.indexation_bps, createdAt: o.created_at, status: o.status.tag,
    }),
  );
  const state: State = {
    now, liquid, deployed, obligations, prices,
    policy: {
      horizonSecs: config.horizon_secs, haircutBps: config.haircut_bps, buffer: config.buffer,
      maxDeployBps: config.max_deploy_bps, minHaircutBps: config.min_haircut_bps,
    },
  };
  return { state, config };
}
