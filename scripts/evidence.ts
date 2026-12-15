// Collects verifiable on-chain evidence from the local logs into deployments/evidence.json, which
// is committed and read by the public /verify page (logs/ is git-ignored, so a hosted web server
// would not have it).   pnpm evidence
// Only public data: transaction hashes, contract ids, step counts. Re-run after `pnpm smoke`, an
// agent revert demo or keeper runs you want to show.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./lib/deployments";
import { agentEvidence, keeperEvidence, smokeEvidence, type Evidence } from "./lib/evidence-logic";

const read = (p: string): string | null => {
  const f = resolve(ROOT, p);
  return existsSync(f) ? readFileSync(f, "utf8") : null;
};

const ev: Evidence = {
  generatedAt: new Date().toISOString(),
  agent: agentEvidence(read("logs/agent.jsonl") ?? ""),
  keeper: keeperEvidence(read("logs/keeper.jsonl") ?? ""),
  smoke: smokeEvidence(read("logs/smoke.json")),
};
const out = resolve(ROOT, "deployments/evidence.json");
writeFileSync(out, JSON.stringify(ev, null, 2) + "\n");
const reverts = ev.agent.filter((a) => a.status === "reverted").length;
console.log(
  `wrote ${out}: ${ev.agent.length} agent txs (${reverts} reverted on chain), ${ev.keeper.length} keeper txs, smoke ${
    ev.smoke ? `${ev.smoke.passed}/${ev.smoke.total}` : "none (run pnpm smoke)"
  }`,
);
