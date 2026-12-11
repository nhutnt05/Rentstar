// Golden test (docs/03 §1): engine.requiredReserve === vault.required_reserve() on the
// seeded testnet state, read through the generated bindings. Needs network + a deployment.
import { describe, expect, it } from "vitest";
import { Client as PriceAdapter } from "price-adapter";
import { Client as Vault, networks } from "rentstar-vault";
import { requiredReserve, type Obligation, type State } from "./index.js";

const rpcUrl = process.env.TESTNET_RPC_URL ?? "https://soroban-testnet.stellar.org";
const vault = new Vault({ ...networks.testnet, rpcUrl });

describe("parity with RentstarVault on testnet", () => {
  it("requiredReserve === vault.required_reserve()", async () => {
    const [cfg, now, obs, liquid, deployed] = await Promise.all([
      vault.config().then((t) => t.result),
      vault.now().then((t) => t.result),
      vault.obligations().then((t) => t.result),
      vault.liquid().then((t) => t.result),
      vault.deployed().then((t) => t.result),
    ]);
    const adapter = new PriceAdapter({ contractId: cfg.price_adapter, networkPassphrase: networks.testnet.networkPassphrase, rpcUrl });
    const currencies = [...new Set(obs.map((o) => o.currency))];
    // Same checked price the vault uses (PriceAdapter.price, not price_unchecked).
    const prices = Object.fromEntries(
      await Promise.all(currencies.map(async (c) => [c, (await adapter.price({ currency: c })).result] as const)),
    );
    const state: State = {
      now,
      liquid,
      deployed,
      prices,
      policy: { horizonSecs: cfg.horizon_secs, haircutBps: cfg.haircut_bps, buffer: cfg.buffer, maxDeployBps: cfg.max_deploy_bps },
      obligations: obs.map(
        (o): Obligation => ({
          id: o.id, currency: o.currency, amountLocal: o.amount_local, localDecimals: o.local_decimals,
          firstDue: o.first_due, intervalSecs: o.interval_secs, count: o.count, paidCount: o.paid_count,
          indexationBps: o.indexation_bps, createdAt: o.created_at, status: o.status.tag,
        }),
      ),
    };
    const onChain = (await vault.required_reserve()).result;
    const engine = requiredReserve(state);
    console.log(`vault ${networks.testnet.contractId}: on-chain ${onChain}, engine ${engine}, obligations ${obs.length}, now ${now}`);
    expect(obs.length).toBeGreaterThan(0); // seeded state, not an empty vault
    expect(engine).toBe(onChain);
  });
});
