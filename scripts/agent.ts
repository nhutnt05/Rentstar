// Agent submission (docs/03 §4 step 5): the AGENT key calls vault.agent_execute(p).
// Accepted → normal sign + send. Rejected in simulation → we still put the call on chain so the
// revert is visible on the explorer (docs/05 "revert LadderBreach on explorer | failed tx"):
// a simulation that fails returns no footprint, so we simulate a "probe" — same params but 1 stroop
// deploy/recall, which touches the same ledger entries — reuse its footprint with resources +50 %,
// rebuild the source-account auth entry for the real args, and submit. The network then executes
// the real call and the vault reverts it (e.g. assert_ladder → LadderBreach); only the fee is spent.
// Every attempt is appended to logs/agent.jsonl.
import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  contract,
  Operation,
  rpc,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { client, TESTNET_SERVER } from "./lib/chain";
import { ROOT } from "./lib/deployments";
import { keypair, TESTNET } from "./lib/env";

/** Vault AgentParams as the bindings encode it (adapter undefined = None). */
export interface AgentParamsArg {
  horizon_secs: bigint;
  haircut_bps: number;
  deploy_adapter: string | undefined;
  deploy_amount: bigint;
  recall_adapter: string | undefined;
  recall_amount: bigint;
}

export type AgentResult =
  | { status: "success"; hash: string }
  | {
      status: "reverted";
      /** Contract error code from simulation (e.g. 3 = LadderBreach), null if not a contract error. */
      code: number | null;
      error: string;
      /** Hash of the failed on-chain transaction, null when it could not be submitted. */
      hash: string | null;
      /** True when the network executed the call and recorded it as failed. */
      onChain: boolean;
      note?: string;
    };

const LOG = resolve(ROOT, "logs/agent.jsonl");
const big = (_: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

export function logAgent(entry: Record<string, unknown>): void {
  mkdirSync(resolve(ROOT, "logs"), { recursive: true });
  appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), ...entry }, big) + "\n");
}

export function contractCode(error: string): number | null {
  const m = /Error\(Contract, #(\d+)\)/.exec(error);
  return m ? Number(m[1]) : null;
}

const firstLine = (s: string) => s.split("\n")[0]!.slice(0, 300);

/** Same ledger entries as `p`, amounts the ladder always accepts. */
export const probeOf = (p: AgentParamsArg): AgentParamsArg => ({
  ...p,
  deploy_amount: p.deploy_adapter ? 1n : p.deploy_amount,
  recall_amount: p.recall_adapter ? 1n : p.recall_amount,
});

export async function agentExecute(vault: string, p: AgentParamsArg): Promise<AgentResult> {
  const c = await client(vault, "agent");
  const tx = await contract.Client.invoke(c, "agent_execute", { p });
  const sim = tx.simulation;
  if (sim && !rpc.Api.isSimulationError(sim)) {
    const sent = await tx.signAndSend();
    return { status: "success", hash: sent.sendTransactionResponse?.hash ?? "" };
  }
  const error = sim && rpc.Api.isSimulationError(sim) ? sim.error : "simulation failed";
  const code = contractCode(error);
  const reverted = { status: "reverted" as const, code, error: firstLine(error) };

  const probe = await contract.Client.invoke(c, "agent_execute", { p: probeOf(p) });
  const ps = probe.simulation;
  if (!ps || rpc.Api.isSimulationError(ps)) {
    return { ...reverted, hash: null, onChain: false, note: "probe simulation failed too: not submitted" };
  }
  const hash = await submitWithFootprint(c, vault, p, ps);
  const got = await TESTNET_SERVER().pollTransaction(hash, { attempts: 30 });
  if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) {
    // The state changed between simulation and execution and the vault accepted it.
    return { status: "success", hash };
  }
  return { ...reverted, hash, onChain: got.status === rpc.Api.GetTransactionStatus.FAILED };
}

async function submitWithFootprint(
  c: contract.Client,
  vault: string,
  p: AgentParamsArg,
  probe: rpc.Api.SimulateTransactionSuccessResponse,
): Promise<string> {
  const kp = keypair("agent");
  const args = c.spec.funcArgsToScVals("agent_execute", { p });
  // The probe's auth entry (agent, source-account credentials) with the real arguments.
  const auth = (probe.result?.auth ?? []).map((e) => {
    const root = e.rootInvocation;
    if (root.function.type !== "sorobanAuthorizedFunctionTypeContractFn") return e;
    const fn = root.function.contractFn;
    return new xdr.SorobanAuthorizationEntry({
      credentials: e.credentials,
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({ contractAddress: fn.contractAddress, functionName: fn.functionName, args }),
        ),
        subInvocations: root.subInvocations,
      }),
    });
  });
  const data = probe.transactionData.build();
  const r = data.resources;
  const resourceFee = (BigInt(data.resourceFee) * 3n) / 2n;
  const sorobanData = new SorobanDataBuilder(data)
    .setResources(Math.ceil(r.instructions * 1.5), r.diskReadBytes, r.writeBytes)
    .setResourceFee(resourceFee)
    .build();
  const server = TESTNET_SERVER();
  const account = await server.getAccount(kp.publicKey());
  const built = new TransactionBuilder(account, {
    fee: (100n + resourceFee).toString(),
    networkPassphrase: TESTNET.networkPassphrase,
  })
    .addOperation(Operation.invokeContractFunction({ contract: vault, function: "agent_execute", args, auth }))
    .setSorobanData(sorobanData)
    .setTimeout(60)
    .build();
  built.sign(kp);
  const res = await server.sendTransaction(built);
  if (res.status === "ERROR") throw new Error(`sendTransaction ERROR: ${res.errorResult?.toXDR("base64") ?? "unknown"}`);
  return res.hash;
}
