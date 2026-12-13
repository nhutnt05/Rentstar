"use client";
// Browser side of a Trustless Work action (docs/03 §6): the server builds the unsigned XDR
// (POST /api/tw), the owner's wallet signs it, the server relays it (POST /api/tw/submit).
import { TESTNET_PASSPHRASE } from "./wallet";

type Kit = typeof import("@creit-tech/stellar-wallets-kit/sdk").StellarWalletsKit;

export type TwAction =
  | { action: "deploy"; landlord: string; milestones: { description: string; amount: string }[] }
  | { action: "approve" | "release"; escrow: string; milestone: number };

export interface TwSubmitted {
  hash: string;
  contractId: string | null;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

export async function twSignAndSubmit(vault: string, owner: string, kit: Kit, a: TwAction): Promise<TwSubmitted> {
  const q = `?vault=${encodeURIComponent(vault)}`;
  const { xdr } = await post<{ xdr: string }>(`/api/tw${q}`, { ...a, owner });
  let signed: string;
  try {
    ({ signedTxXdr: signed } = await kit.signTransaction(xdr, { networkPassphrase: TESTNET_PASSPHRASE, address: owner }));
  } catch (e) {
    const msg = String((e as { message?: string })?.message ?? e);
    throw new Error(/reject|declin|denied|cancel/i.test(msg) ? "You rejected the request in your wallet." : msg);
  }
  return post<TwSubmitted>(`/api/tw/submit${q}`, { signedXdr: signed });
}
