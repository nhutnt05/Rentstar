<div align="center">

# Rentstar ⭐

**Rent and bills in pesos or lira, saved in USDC, paid in full and on time.**

An obligation-aware vault on Stellar / Soroban. You keep USDC; your landlord is paid in local currency;
the contract keeps the next months of rent untouchable.

**[Open the live demo](https://rentstar-production-b73c2c05.up.railway.app)** ·
[Take the 90-second tour](https://rentstar-production-b73c2c05.up.railway.app/app?readonly&tour) ·
[A public rent receipt](https://rentstar-production-b73c2c05.up.railway.app/receipt/2c27991a1b3c397b21254b109b07f4e52512936bef1ee661304908b6d6bbd91f) ·
[Live bot health](https://rentstar-production-b73c2c05.up.railway.app/api/health)

[![Stellar testnet](https://img.shields.io/badge/Stellar-testnet-7D00FF)](https://stellar.expert/explorer/testnet/contract/CDQPOEFTIAF6P4S7LUSR4R5GKNRHJIKI54NCXG4JWBG4V73ZSDNKACJF)
[![Soroban](https://img.shields.io/badge/Soroban-soroban--sdk%2030-0B1220)](contracts)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

### ▶️ Demo video (3 min)

[![Rentstar demo video (2:56): currency shock, blocked withdrawal, on-time payment, receipt, AI agent, passkey sandbox](assets/readme/video-thumb.png)](https://youtu.be/F61fiAAQzo4)

[Watch on YouTube](https://youtu.be/F61fiAAQzo4) · 2:56 · English narration

![Rentstar landing page: "Rent that is never late, in any currency."](assets/readme/hero.png)

<p align="center">
<a href="#rentstar-in-30-seconds">In 30 seconds</a> ·
<a href="#the-problem">Problem</a> ·
<a href="#see-it-work">See it work</a> ·
<a href="#how-it-works">How it works</a> ·
<a href="#ecosystem-tools-used-bonus">Ecosystem tools</a> ·
<a href="#security-and-trust">Security</a> ·
<a href="#quick-start">Quick start</a>
</p>

| | |
|---|---|
| **Hackathon** | Build Your Bridge (Stellar Chile · Stellar Türkiye · Rise In), Dec 8–21, 2026 |
| **Track** | DeFi & Savings |
| **Network** | Stellar **testnet**; Reflector **mainnet** read-only for real FX prices |

## Rentstar in 30 seconds

- **You owe in pesos or lira, you save in dollars.** Register rent, tuition or bills in CLP, TRY or ARS; deposit USDC. The vault prices every bill with the **Reflector** FX oracle.
- **The rent money cannot leave early.** After every move that lowers liquid USDC, the contract checks `liquid ≥ bills due in the next 35 days × FX × (1 + haircut)`. A withdrawal that would break it reverts with `LadderBreach`. Only the true surplus can be withdrawn or earn yield.
- **Never late, never partial.** Before each due date anyone (our keeper bot) can call `pay()`. It converts at the oracle price, rounded up in the landlord's favour, and sends USDC only to the payee registered for that bill: an address or a **Trustless Work** escrow.
- **An AI agent that cannot overspend.** It proposes the haircut and reserve window from FX stress tests and explains them in plain words. Every number comes from the engine, never from the LLM, and the contract rejects any proposal that would underfund a bill.
- **A receipt anyone can check.** Every payment has a public page read from the chain: amount in pesos and USDC, due date, on time or late, and what the transfer cost (0.00096 XLM vs. the 6.36% average for sending money abroad).
- **No wallet needed to try it.** A **passkey** (Face ID / fingerprint) creates a smart account; our relayer pays the fees. Five test USDC and two minutes later you have your own vault paying its own rent.
- **Checked in code.** 116 contract tests (every contract error variant has one) and 209 TypeScript tests; everything below links to the explorer.

## The problem

People in Chile, Argentina and Türkiye save in dollars to protect their money, but they **owe** rent, tuition and
bills in local currency. The exchange rate moves between the day they save and the day they pay.

- **Türkiye:** rents rose **38.61%** year on year in November 2026, faster than headline inflation (30.08%), and the
  legal cap for December lease renewals is the 12-month CPI average, **31.13%**
  ([Daily Sabah on TÜİK data](https://www.dailysabah.com/business/economy/turkiyes-inflation-edges-back-above-30-but-underlying-trend-eases),
  [Aralık 2026 cap](https://www.gzt.com/gundem/aralik-ayi-kira-artis-orani-2026-belli-oldu-tuik-kira-zammi-ne-kadar-nasil-hesaplanir-4285526)).
- **Argentina:** **33.1%** year-on-year inflation in October 2026, 2.2% in the month
  ([INDEC figures, Rankia](https://www.rankia.com.ar/noticias/bolsa/7550399-inflacion-octubre-2026-ipc-indec-fue-2-mas-alto-abril)).
- **Chile:** many leases are written in UF, an inflation-indexed unit, or adjusted by CPI
  ([Monedario](https://monedario.cl/posts/reajuste-arriendo-uf-ipc-chile/)), and about **1.9 million** foreign
  residents live in the country (INE–SERMIG estimate for end 2023,
  [SERMIG](https://serviciomigraciones.cl/sermig-e-ine-presentaron-estimacion-de-personas-extranjeras-residentes-habituales-en-chile-2023/)).
- Existing savings apps pay "what they can" and mark the installment **Partial** or **Failed** after the fact.

> Rentstar doesn't promise yield. It promises your rent is **never late, never partial**.

## See it work

**On the live demo press _Try the guided demo_** (no wallet). Six steps on the shared demo vault: a CLP +12% shock,
an attempt to withdraw everything, a jump to the due date, the keeper paying the rent, and the public receipt.
Then **Try it yourself** runs the same flow on a vault of your own.

![Tour step 3: withdraw(129.41 USDC) is blocked with LadderBreach #3; only the 81.48 USDC above the reserve could leave](assets/readme/ladder-blocked.png)

### The ladder on the demo vault, 18 Dec 2026

| Step | Result | Proof |
|---|---|---|
| The CLP price jumps 12% (demo shock on the mock oracle) | the reserve the contract keeps rises from 47.78 to 53.68 USDC | [`c0d32c93…`](https://stellar.expert/explorer/testnet/tx/c0d32c93f46331faced8bb8e3c89f674da0bf525baee991aea7c4d2adc8adf39) |
| The owner tries `withdraw(179.11 USDC)`, rent included | **`LadderBreach` (#3)**; `withdraw` of the excess only (125.43 USDC) would pass | simulated on testnet RPC with the vault's real state, nothing signed ([`assert_ladder`](contracts/vault/src/lib.rs#L319), [`withdraw`](contracts/vault/src/lib.rs#L364)); run it yourself: tour step 3 |
| The vault clock moves into the 3-day pay window | due 24 Dec 2026 | [`2cc58acc…`](https://stellar.expert/explorer/testnet/tx/2cc58accecc09ec9ea44012fea05d76248648901306096e86a3ead232e6f697e) |
| The keeper calls `pay()` | 45,000 CLP paid as 49.7015302 USDC to the registered payee, **on time** | [`2c27991a…`](https://stellar.expert/explorer/testnet/tx/2c27991a1b3c397b21254b109b07f4e52512936bef1ee661304908b6d6bbd91f) · [receipt](https://rentstar-production-b73c2c05.up.railway.app/receipt/2c27991a1b3c397b21254b109b07f4e52512936bef1ee661304908b6d6bbd91f) |

The payment ran while the shock was still on, so 45,000 CLP cost more USDC than at the mainnet rate; closing the
tour puts the mainnet price back.

### A visitor's own vault, same day

A passkey account created in the browser, no extension and no XLM: smart account
[`CCVBX6…MPVR`](https://stellar.expert/explorer/testnet/contract/CCVBX6WAQUXJ3555OGOLCJKEAKXQQ7ATE3RYRPRGXMDRVIYTF3OZMPVR)
got its own vault [`CBGHV3…MLLZ`](https://stellar.expert/explorer/testnet/contract/CBGHV367LD3GNRPWVXEZ4FUEH6H4J6RFPPYIDMU2GVWQ2ZLWYDEWMLLZ),
5 test USDC ([`2444588a…`](https://stellar.expert/explorer/testnet/tx/2444588a4c1610d98727aaf13e00c1ace04ed235bcc484fe536c4f78073658b2)),
deposited them, added a 1,500 CLP rent, and the keeper paid it on time
([`fb334230…`](https://stellar.expert/explorer/testnet/tx/fb334230db1df24eb16ded57f4f1e7ecd9eb900dc707f0e1c6ce0a9b4df023b3),
[receipt](https://rentstar-production-b73c2c05.up.railway.app/receipt/fb334230db1df24eb16ded57f4f1e7ecd9eb900dc707f0e1c6ce0a9b4df023b3)).
This was our own test run.

<table>
<tr>
<td width="50%"><img src="assets/readme/receipt.png" alt="Public rent receipt: CLP 45,000 paid as 49.70 USDC, PAID ON TIME, network fee 0.0009575 XLM vs about 3.16 USDC for a typical money transfer" /></td>
<td width="50%"><img src="assets/readme/record.png" alt="Rent record of the demo vault: every payment on time, each linked to its receipt and transaction" /></td>
</tr>
<tr>
<td>The receipt: read from the vault's <code>Paid</code> event, with the real network fee.</td>
<td>The rent record a tenant can show a new landlord.</td>
</tr>
</table>

## How it works

```mermaid
flowchart TB
  subgraph Mainnet["Stellar mainnet (read only)"]
    RM["Reflector FX oracle"]
  end
  subgraph Testnet["Stellar testnet"]
    RT["Reflector FX testnet (ARS)"]
    MO["MockSep40Oracle (CLP, TRY mirror)"]
    PA["PriceAdapter (median of 5, staleness)"]
    V["RentstarVault (obligations, ladder invariant)"]
    Y["MockYieldPool (surplus only)"]
    E["Trustless Work escrow"]
    L["Landlord"]
  end
  T["Tenant (Freighter or passkey)"] -- "deposit / add_obligation / withdraw (excess only)" --> V
  RM -- "relayer reads" --> R["Relayer"]
  R -- "set_price" --> MO
  RT --> PA
  MO --> PA
  PA -- "local currency to USDC" --> V
  V -- "deploy_excess / recall" --> Y
  K["Keeper"] -- "rebalance(), pay()" --> V
  V -- "pay(): USDC at oracle price" --> E
  E -- "release" --> L
  A["AI agent"] -- "proposals" --> V
  W["Web app"] -. "reads" .-> V
```

- **Contracts** (Rust, `soroban-sdk` 30): `RentstarVault`, `PriceAdapter`, `MockSep40Oracle`, `MockYieldPool`.
  Money is `i128` everywhere; conversions round up in favour of the payee; at most 24 active obligations per vault.
- **Off-chain** (TypeScript): `packages/engine` (cash ladder + FX stress, pure functions), `scripts/relayer.ts`
  (Reflector mainnet → mock oracle), `scripts/keeper.ts` (`rebalance()` + `pay()` when due, heartbeat, Telegram alert).
- **Web** (Next.js): dashboard, ladder timeline, stress table, agent proposals, public receipts `/receipt/[tx]`,
  rent record `/record/[vault]`, landlord page `/landlord/[escrow]`, in English, Spanish and Turkish.

## Stellar tools used

| Tool | Use |
|---|---|
| Soroban smart contracts (Rust) | `RentstarVault`, `PriceAdapter`, `MockSep40Oracle`, `MockYieldPool` |
| Reflector oracle (SEP-40, FX feed) | Local-currency → USD pricing |
| Trustless Work | Multi-release escrow as the rent payee |
| Smart accounts (passkeys) | Seedless sign-in, fees paid by our relayer |
| Stellar RPC, `@stellar/stellar-sdk` 17.5, Stellar CLI | Deploy, generated TS bindings, simulation, fee inspection |
| Freighter / Stellar Wallets Kit | Wallet sign-in and signing |
| USDC on Stellar testnet (Circle SAC) | Settlement asset |

## Ecosystem tools used (bonus)

Three of the listed ecosystem tools are integrated and running on testnet.

| Tool | Where in the code | What it does in Rentstar | On-chain evidence |
|---|---|---|---|
| **Reflector** | `contracts/price_adapter`, `scripts/relayer.ts`, `apps/web/src/components/dashboard/FxCard.tsx` | The relayer reads Reflector **mainnet** FX and mirrors CLP/TRY to the testnet mock oracle; ARS is read from **Reflector testnet** directly. The vault converts every obligation at this price. | Reflector mainnet [`CBKGPW…CJZC`](https://stellar.expert/explorer/public/contract/CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC), Reflector testnet [`CCSSOH…NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W), CLP price push [`8f99d99c…`](https://stellar.expert/explorer/testnet/tx/8f99d99cbc95b77618d98e3fa42259cd641834f25760a72bbe3aafb69498e7be) |
| **Trustless Work** | `scripts/tw.ts`, `scripts/tw-evidence.ts`, `apps/web/src/server/tw.ts`, `apps/web/src/lib/twClient.ts`, `apps/web/src/lib/escrow.ts` | A multi-release escrow is the payee of a rent obligation: milestone 0 = security deposit, one milestone per month. The vault's `pay()` funds the month with a plain USDC transfer; the landlord marks it completed, the tenant approves and releases. End to end on the current deployment with `pnpm --filter @rentstar/scripts tw:evidence`. | 20 Dec 2026, vault [`CAJ2DW…OMUH`](https://stellar.expert/explorer/testnet/contract/CAJ2DWJC53V7OVLYVQMI45ZZYVJ2Y6IMNRSQWSSJXSURHPPW4DVZOMUH) (same WASM as the demo vault) pays escrow [`CDFF6F…BXDZW`](https://stellar.expert/explorer/testnet/contract/CDFF6FTEK2LAE7JPXA7VXIENYCXZW7EROPY6HCBD7CVNITMYPS3BXDZW): `pay()` 1,500 CLP → 1.4804990 USDC into the escrow [`fe94e887…`](https://stellar.expert/explorer/testnet/tx/fe94e88743ed137c26637b68e7f08739fbb4491736d0562878e10ff380927378), completed by the landlord [`067ae8ef…`](https://stellar.expert/explorer/testnet/tx/067ae8ef6cedc589d8b3d167176991cf2b91fe6b8d830e0ad39988827ff9f342), approved [`2efe106d…`](https://stellar.expert/explorer/testnet/tx/2efe106dc2b21bb67160b2129472ba0bfba7f5b74d89bdc6d7c1174a7ef610f8) and released by the tenant [`a6efdcde…`](https://stellar.expert/explorer/testnet/tx/a6efdcdeeb0fb8a0ffc4aaf7445132ec2885751d905a2a9352d6a9642eef0760) (landlord +1.4760576 USDC after the 0.3% TW fee). [Landlord page](https://rentstar-production-b73c2c05.up.railway.app/landlord/CDFF6FTEK2LAE7JPXA7VXIENYCXZW7EROPY6HCBD7CVNITMYPS3BXDZW) · [receipt](https://rentstar-production-b73c2c05.up.railway.app/receipt/fe94e88743ed137c26637b68e7f08739fbb4491736d0562878e10ff380927378) |
| **Passkey Kit / Smart Wallets** | `apps/web/src/lib/passkeyCore.ts`, `apps/web/src/components/PasskeyPanel.tsx`, `apps/web/src/server/sponsor.ts`, `apps/web/src/app/api/passkey/*` | Sign in with Face ID / fingerprint ([smart-account-kit](https://github.com/stellar/smart-account-kit) 0.11.1, the successor of passkey-kit). Our relayer pays the fees through an allow-list: only the smart-account WASM, and only `deposit` / `withdraw` / `add_obligation` / `set_demo_operator` (keeper) on a registered vault. Labelled **demo, unaudited** in the UI. | Smart account [`CCVBX6…MPVR`](https://stellar.expert/explorer/testnet/contract/CCVBX6WAQUXJ3555OGOLCJKEAKXQQ7ATE3RYRPRGXMDRVIYTF3OZMPVR) owning vault [`CBGHV3…MLLZ`](https://stellar.expert/explorer/testnet/contract/CBGHV367LD3GNRPWVXEZ4FUEH6H4J6RFPPYIDMU2GVWQ2ZLWYDEWMLLZ), rent paid [`fb334230…`](https://stellar.expert/explorer/testnet/tx/fb334230db1df24eb16ded57f4f1e7ecd9eb900dc707f0e1c6ce0a9b4df023b3) (18 Dec 2026) |
| ZK on Soroban | — | Roadmap: "proof of on-time rent" (below). | not built |

Not used: Cavos (organisers did not confirm it counts for the bonus), Fystack / Gaian (separate sponsored track).

## What is mocked on testnet, and why

Every mock is labelled in the UI.

| Mock | Why | What is real |
|---|---|---|
| `MockSep40Oracle` for CLP and TRY | Reflector testnet does not publish these currencies | The prices: the relayer copies **Reflector mainnet** values; ARS comes from Reflector testnet directly. The demo "FX shock" moves only the mock; the guided tour undoes its shocks when it closes. |
| `MockYieldPool` | No testnet yield venue we could rely on for the demo; Blend is on the roadmap | The adapter interface, exposure limits and recall path the vault uses |
| Demo clock (`demo_mode`, time offset) | Rent is monthly; judges cannot wait 30 days | The ledger: `pay()` still checks the due date against the vault clock. `demo_mode` is fixed at `init` and cannot be turned on later. |
| Amounts scaled 10× down (45,000 CLP, ~180 USDC) | Testnet USDC faucet limits | The conversion and rounding logic |
| Sandbox faucet (5 test USDC per visitor) | Visitors have no testnet USDC | Sent from our relayer's float, once per account |

## Security and trust

### What each key can do

| Key | Can | Cannot |
|---|---|---|
| **Owner** (tenant, Freighter or passkey) | deposit; add a bill; [`withdraw`](contracts/vault/src/lib.rs#L364) the surplus | take the rent money out (`withdraw` ends with [`assert_ladder`](contracts/vault/src/lib.rs#L319)); cancel a bill alone ([`cancel_obligation`](contracts/vault/src/lib.rs#L537) needs the payee's signature too) |
| **Keeper** (bot on our server) | call [`pay`](contracts/vault/src/lib.rs#L668) and `rebalance`, which anyone may call; move the clock of a demo vault forward ([`set_time_offset`](contracts/vault/src/lib.rs#L497)) | send USDC anywhere but the payee registered for that bill; pay before the pay window; move the clock of a vault not created with `demo_mode`, or move any clock back |
| **Agent** (AI proposals) | [`agent_execute`](contracts/vault/src/lib.rs#L599): set haircut and reserve window, move surplus between allow-listed adapters | go below the owner's floors (`BelowFloor`), use an adapter that is not allow-listed, or leave the vault under its reserve (`LadderBreach`); it has no withdraw path |
| **Relayer** (web server) | pay the fees of passkey transactions on the allow-list; push prices to the testnet mock oracle | authorise anything else: any auth entry for its own account is refused ([`sponsor.ts`](apps/web/src/server/sponsor.ts)) |

### What the code guarantees

- Money is integers (`i128` in Rust, `bigint` in TypeScript); local → USDC rounds up in the payee's favour.
- Every function that lowers liquid USDC ends with the ladder check, except `pay()`: it settles the very payment the
  reserve was held for, so rent never fails because of an unrelated shortfall.
- The only ways out of a vault: `pay()` to the registered payee, `withdraw()` to the owner (ladder-checked), and
  deposits into allow-listed yield adapters.
- The LLM never produces a financial number: the engine computes, the LLM explains and picks among engine-validated options.
- The web server never holds `ADMIN_SECRET`, `TENANT_SECRET` or `LANDLORD_SECRET`; no secret reaches the browser.

### What you trust us for (testnet demo)

- The relayer is also the admin of the testnet mock oracle, so a stolen relayer key could set a wrong CLP or TRY
  price. The mainnet plan is to read Reflector directly and add a second price source with a deviation check.
- The keeper, relayer and web app run on one Railway service; if it stops, nobody calls `pay()` until it is back
  (anyone else can call it, and `/api/health` shows the last pass of each bot).
- Passkey support uses smart-account-kit 0.11.1, which is unaudited; it is labelled as such in the UI.

## Deployed contracts (testnet)

Deployed 2026-12-14 (ledger 6247750) with `pnpm demo:reset`; source of truth: [deployments/testnet.json](deployments/testnet.json).
Smoke-tested with `pnpm smoke` (every contract function).

| Contract | Address | Explorer |
|---|---|---|
| RentstarVault (demo, Chile CLP) | `CDQPOEFTIAF6P4S7LUSR4R5GKNRHJIKI54NCXG4JWBG4V73ZSDNKACJF` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CDQPOEFTIAF6P4S7LUSR4R5GKNRHJIKI54NCXG4JWBG4V73ZSDNKACJF) |
| RentstarVault (Türkiye mode, TRY) | `CDYE7HD275LZCXWOIMYSNKKFAWBYP73DU4WC735NJWAO6XLTLLLK4IS6` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CDYE7HD275LZCXWOIMYSNKKFAWBYP73DU4WC735NJWAO6XLTLLLK4IS6) |
| PriceAdapter | `CBESB5NANXJ3U3WKACHFSRNXPT7TDPTXHLPKXWRFCO73EC5ZZXEIRYZZ` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CBESB5NANXJ3U3WKACHFSRNXPT7TDPTXHLPKXWRFCO73EC5ZZXEIRYZZ) |
| MockSep40Oracle (mock mirroring Reflector mainnet) | `CBMGPXFGO5NYVFN2AL22IT337RRX5HLKL3LUIOONPBZ4NYITFC326FZK` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CBMGPXFGO5NYVFN2AL22IT337RRX5HLKL3LUIOONPBZ4NYITFC326FZK) |
| MockYieldPool (mock) | `CCW5TSPNGHDRAQMTZ4V7I4O4LU53OV4YKLLH6AIY3HWQPQ36TBDLNQ6Z` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CCW5TSPNGHDRAQMTZ4V7I4O4LU53OV4YKLLH6AIY3HWQPQ36TBDLNQ6Z) |
| Reflector FX (testnet, ARS source) | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |
| USDC (Circle testnet SAC) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |

Service accounts (their transaction history shows the bots at work):

| Role | Account | Explorer |
|---|---|---|
| Keeper (`rebalance`, `pay`) | `GCOLT53UDFU7V5ZNPNUGF7XWQFCBUG27WQ3QT7YKTR5S2NWOTGX5CU5U` | [stellar.expert](https://stellar.expert/explorer/testnet/account/GCOLT53UDFU7V5ZNPNUGF7XWQFCBUG27WQ3QT7YKTR5S2NWOTGX5CU5U) |
| Relayer (price pushes, passkey fees) | `GAP5237A2344HFIWBQ7DVCKCQRBS4RXUTMTDJTSME6CBRSPKSFRQJ3S3` | [stellar.expert](https://stellar.expert/explorer/testnet/account/GAP5237A2344HFIWBQ7DVCKCQRBS4RXUTMTDJTSME6CBRSPKSFRQJ3S3) |

## Quick start

The contracts are already deployed on testnet (addresses above), so you can run the app without deploying anything.

**Look around (no keys, no Rust, no Stellar CLI).** Needs Node 22.12+ and pnpm.

```bash
pnpm install
pnpm bindings:build             # compile the generated contract clients
cp .env.example .env            # then set DEMO_MODE=false: the demo controls need the keys below
pnpm dev:web                    # http://localhost:3000
```

Dashboard, receipts and rent records read the live testnet contracts.

**Run everything (web + relayer + keeper).** Also needs the relayer, keeper and agent testnet keys of this deployment, in `.env` or as `stellar keys` identities with those names.

```bash
pnpm dev                        # all three, one terminal; Ctrl+C stops them
```

Each part also runs alone: `pnpm dev:web`, `pnpm relayer`, `pnpm keeper` (the last two accept `--once`).

**Tests.**

```bash
pnpm contracts:test             # cargo test: 116 tests, every contract error variant has one
pnpm -r typecheck && pnpm -r test   # 209 tests: engine 37, scripts 47, web 125
```

Environment variables are listed and explained in [.env.example](.env.example).

## Prior art & how we differ

| Project | What it does | Rentstar differs |
|---|---|---|
| Rinde | Recurring bills from USD savings earning yield; funds not locked; shortfall → Partial / Failed | On-chain reserve invariant; obligations priced in CLP/TRY via Reflector; warns before a shortfall |
| Local402 | Prices API calls in local currency, pays USDC at request time | Multi-month obligations; FX risk over time held by reserve + haircut |
| Smart Treasury Account (SCF #44) | Policy treasury, payroll, recurring payments | Forecast-driven (cash ladder + stress test), not only spending limits |
| Mooring / REAPP / Policywright | Spending limits for AI agents | The agent only proposes; the contract enforces a *solvency* invariant |
| TroqPay and other "yield until it settles" apps | Yield until the payment settles | We lead with the *guarantee*; yield is a by-product |

## Roadmap

- **Reflector mainnet** reads for every currency once Rentstar moves to mainnet, and a second price source with a
  deviation check.
- **Blend v2** adapter: real yield on the surplus in place of `MockYieldPool`.
- **UF (Chile) and TÜFE (Türkiye) indexation** pushed by the relayer, so indexed rents follow the official index.
- **ZK "proof of on-time rent"**: a tenant proves "6 of 6 months paid on time" to a new landlord without revealing
  amounts or addresses (Noir circuit over `Paid` events, verified on Soroban). Useful for migrants without local credit history.
- **SCF** (Stellar Community Fund) application.

## Hackathon notes

- **Built during the hackathon.** The repository's first commit is from 8 December 2026, the day submissions opened.
  The idea ports the cash-ladder design of RunwayMind, an earlier project on Avalanche; all code here is new.
- **Team:** solo developer ([@nhutnt05](https://github.com/nhutnt05)): contracts, off-chain services, web app, README and video.
- **Written with AI assistance:** much of the code, tests and docs were written with Claude Code (Anthropic); the
  developer chose what to build, reviewed the changes and ran every on-chain step. The assistant worked under fixed
  rules: money as integers, a ladder check after every outflow, a test for every error variant, no secrets in git.
- **Libraries:** `soroban-sdk` 30, `@stellar/stellar-sdk` 17.5, Stellar Wallets Kit 2.8, `smart-account-kit` 0.11.1,
  `@anthropic-ai/sdk`, Next.js 16, React 19, Tailwind 4, Vitest.
- **External services:** Stellar testnet RPC and Horizon, Reflector (mainnet and testnet), Trustless Work API (dev),
  Circle testnet USDC, Railway (hosting).
- **License:** MIT. See [LICENSE](LICENSE).
