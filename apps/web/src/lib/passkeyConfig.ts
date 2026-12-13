// Smart-account (passkey) constants shared by browser and server (docs/09 §4, Day 9 / P4).
// Values from smart-account-kit's testnet demo config (github.com/stellar/smart-account-kit,
// demo/.env.example and docs/deployments-stellar-accounts-0.8-2026-10-25.md): OpenZeppelin
// stellar-accounts v0.8.0 account WASM and the testnet WebAuthn verifier. Overridable via env.
export const SMART_ACCOUNT_WASM_HASH =
  process.env.NEXT_PUBLIC_SMART_ACCOUNT_WASM_HASH?.trim() || "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
export const WEBAUTHN_VERIFIER =
  process.env.NEXT_PUBLIC_WEBAUTHN_VERIFIER?.trim() || "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";

/** Vault functions the server sponsors for a passkey owner (fee paid by the relayer key). */
export const SPONSORED_VAULT_FNS = ["deposit", "withdraw", "add_obligation", "set_demo_operator"] as const;

/** Demo top-up sent to a new smart account (DEMO_MODE only), stroops. */
export const DEMO_TOPUP = 50_000_000n; // 5 USDC
