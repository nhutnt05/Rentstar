// Owner approval of an agent proposal (docs/03 §5 "Approve auth"): the owner's wallet signs a
// plain-text message per SEP-53 (Freighter/Varial signMessage: "a base64-encoded Ed25519 signature.
// Follows SEP-53", docs.varialwallet.com/extension-varial-sdk/signing.md); the server verifies it
// with stellar-sdk Keypair.verifyMessage (SHA-256("Stellar Signed Message:\n" + message)) against
// the vault's owner. The message names the vault, the proposal id and a time, so a signature
// cannot be reused for another proposal, vault, or later (plus a replay set in the route).
import { Keypair } from "@stellar/stellar-sdk";

export const APPROVAL_TITLE = "Rentstar: approve agent proposal";
/** A signature is accepted for 5 minutes (and up to 1 minute of clock skew ahead). */
export const MAX_AGE_MS = 5 * 60_000;
export const MAX_SKEW_MS = 60_000;

export interface Approval {
  vault: string;
  proposal: string;
  owner: string;
  issued: string;
}

export function approvalMessage(a: Approval): string {
  return [APPROVAL_TITLE, `vault: ${a.vault}`, `proposal: ${a.proposal}`, `owner: ${a.owner}`, `issued: ${a.issued}`].join("\n");
}

export function parseApproval(message: string): Approval | null {
  const lines = message.split("\n");
  if (lines.length !== 5 || lines[0] !== APPROVAL_TITLE) return null;
  const out: Record<string, string> = {};
  for (const [i, key] of ["vault", "proposal", "owner", "issued"].entries()) {
    const prefix = `${key}: `;
    const line = lines[i + 1]!;
    if (!line.startsWith(prefix)) return null;
    out[key] = line.slice(prefix.length);
  }
  return out as unknown as Approval;
}

/** base64 → 64 bytes, or null. */
function decodeSignature(b64: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return bytes.length === 64 ? bytes : null;
}

/**
 * Why the approval is refused, or null when it is valid for (vault, proposal) signed by `owner`.
 * `nowMs` is the server's real time (not the vault's demo clock).
 */
export function checkApproval(
  message: string,
  signatureB64: string,
  expected: { vault: string; proposal: string; owner: string },
  nowMs: number,
): string | null {
  const a = parseApproval(message);
  if (!a) return "message is not a Rentstar approval";
  if (a.vault !== expected.vault) return "message is for another vault";
  if (a.proposal !== expected.proposal) return "message is for another proposal";
  if (a.owner !== expected.owner) return "only the vault owner can approve";
  const t = Date.parse(a.issued);
  if (!Number.isFinite(t)) return "bad issued time";
  if (t > nowMs + MAX_SKEW_MS) return "issued time is in the future";
  if (nowMs - t > MAX_AGE_MS) return "approval expired: sign again";
  const sig = decodeSignature(signatureB64);
  if (!sig) return "signature must be 64 bytes, base64";
  let ok = false;
  try {
    ok = Keypair.fromPublicKey(expected.owner).verifyMessage(message, sig);
  } catch {
    ok = false;
  }
  return ok ? null : "signature does not match the owner";
}
