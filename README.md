# Rentstar ⭐

**Rent and bills in pesos or lira, saved in USDC — guaranteed paid in full, on time.**
An obligation-aware vault on Stellar / Soroban.

| | |
|---|---|
| **Live demo** | _link added before submission_ (hosted on Railway, Stellar testnet) |
| **Video (3 min)** | _link added before submission_ |
| **Hackathon** | Build Your Bridge (Stellar Chile · Stellar Türkiye · Rise In), Dec 8–21, 2026 |
| **Track** | DeFi & Savings |
| **Network** | Stellar **testnet**; Reflector **mainnet** read-only for real FX prices |

> Rentstar doesn't promise yield. It promises your rent is **never late, never partial**.

---

## The problem

People in Chile, Argentina and Türkiye save in dollars to protect their money, but they **owe** rent,
tuition and bills in local currency. The exchange rate moves between the day they save and the day they pay.

- **Türkiye:** rent inflation 38.6% year on year (Nov 2026); the legal rent-increase cap is the 12-month CPI
  average, 31.13% for Dec 2026.
- **Argentina:** 33.1% year-on-year inflation (Oct 2026).
- **Chile:** rent is often indexed to the UF; 1.9 million migrants send money home.
- Existing savings apps pay "what they can" and mark the installment **Partial** or **Failed** after the fact.

## What Rentstar does

1. The tenant registers obligations in **local currency** (CLP, TRY, ARS…): rent, tuition, invoices.
2. The tenant deposits **USDC**. The vault prices every obligation with the **Reflector FX oracle** (SEP-40).
3. The contract enforces a **cash-ladder invariant** after every operation that lowers liquid USDC:
   `liquid USDC ≥ Σ obligations due within H days × FX × (1 + haircut) + buffer`.
   Only the true surplus can go to yield.
4. Before the due date **anyone** (our keeper bot) can call `pay()`: it converts at the oracle price, rounded up in
   the landlord's favour, and sends USDC to the landlord's **Trustless Work escrow** or address.
5. An **AI agent** proposes reserve parameters from FX stress tests and explains them in plain words. The numbers come
   from the engine, never from the LLM, and any proposal that would underfund a bill is **rejected on-chain** (`LadderBreach`).
6. Sign in with **Freighter** or a **passkey** (Face ID / fingerprint, no seed phrase).

**Try it in 90 seconds.** On the live demo press **Try the guided demo**. Six steps on the shared demo vault:
a CLP +12% FX shock, an attempt to withdraw everything (the contract answers `LadderBreach #3`), a jump to the due
date, the keeper paying the rent, and the public receipt with the real network fee. Then **Try it yourself** creates
a vault of your own with 5 test USDC.

## How it works

```mermaid
flowchart LR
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
  A["AI agent"] -- "proposal (rejected if it breaks the ladder)" --> V
  W["Web app"] -. "reads views + events" .-> V
```

- **Contracts** (Rust, `soroban-sdk`): `RentstarVault`, `PriceAdapter`, `MockSep40Oracle`, `MockYieldPool`.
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
| **Trustless Work** | `scripts/tw.ts`, `apps/web/src/server/tw.ts`, `apps/web/src/lib/twClient.ts`, `apps/web/src/lib/escrow.ts` | A multi-release escrow is the payee of a rent obligation: milestone 0 = security deposit, one milestone per month. The vault's `pay()` funds the month with a plain USDC transfer; the tenant approves and releases on `/app`. | Escrow [`CCKUJJ…SDVE`](https://stellar.expert/explorer/testnet/contract/CCKUJJHVEF5RWBSEMMLLKGNU5COKP37CLNF3QISFFOQHTOALFFZDSVDE): funded by a direct transfer [`bc5d0b4f…`](https://stellar.expert/explorer/testnet/tx/bc5d0b4f24e161caa69297d0bdf879faacfbb2fbef5cdbdeb72ea4b732e477df), released [`cf148777…`](https://stellar.expert/explorer/testnet/tx/cf14877746e0e6329f26f5eb4755ddc30be44cc1517e00972fec8253feb0dbe4) (landlord +0.997 USDC after the 0.3% TW fee) |
| **Passkey Kit / Smart Wallets** | `apps/web/src/lib/passkeyCore.ts`, `apps/web/src/components/PasskeyPanel.tsx`, `apps/web/src/server/sponsor.ts`, `apps/web/src/app/api/passkey/*` | Sign in with Face ID / fingerprint ([smart-account-kit](https://github.com/stellar/smart-account-kit) 0.11.1, the successor of passkey-kit). Our relayer pays the fees through an allow-list: only the smart-account WASM, and only `deposit` / `withdraw` / `add_obligation` on a registered vault. Labelled **demo, unaudited** in the UI. | Smart account [`CA62LF…IJVC`](https://stellar.expert/explorer/testnet/contract/CA62LFPS4NT7OPRD5D4LP234JRQX3VQCUU2LPUV7G3SIHGQEZSKUIJVC) owning vault [`CCVOB5…M2DA`](https://stellar.expert/explorer/testnet/contract/CCVOB56TGREXVTPCK5GPUY3EK3R75466GT6KRVAXC6AOPVLSGGPDM2DA), demo top-up [`965066ad…`](https://stellar.expert/explorer/testnet/tx/965066adb266f7701f2ac36461e4515fb965f542d6460c123140fa9cf52429d3) |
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

Example keeper rent payment: [`f6021b59…`](https://stellar.expert/explorer/testnet/tx/f6021b59ff65edb7cf185b76c4307364e2aa9e9b2ffc35e0d4a06df9fa610360)
(CLP 1,500 paid as 1.4613569 USDC, network fee 0.0009566 XLM).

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

**Deploy your own copy.** Needs Rust with the `wasm32v1-none` target, the Stellar CLI, and funded testnet keys for every role in `.env.example`. This replaces the addresses in `deployments/testnet.json`.

```bash
pnpm contracts:test
pnpm demo:reset                 # build, deploy, regenerate clients, seed the demo
pnpm dev
```

**Tests.**

```bash
pnpm contracts:test             # cargo test: every contract error variant has a test
pnpm -r typecheck && pnpm -r test
```

### Environment variables

All in [.env.example](.env.example). The web server never holds `ADMIN_SECRET`, `TENANT_SECRET` or `LANDLORD_SECRET`.

| Variable | Needed for | Notes |
|---|---|---|
| `TESTNET_RPC_URL`, `NEXT_PUBLIC_TESTNET_RPC_URL`, `MAINNET_RPC_URL` | everything | public RPCs; defaults work |
| `REFLECTOR_FX_MAINNET`, `REFLECTOR_FX_TESTNET` | prices | Reflector contract IDs (filled in) |
| `USDC_TESTNET`, `USDC_ISSUER`, `RELAY_CURRENCIES` | prices, deposits | filled in |
| `RELAYER_SECRET`, `KEEPER_SECRET`, `AGENT_SECRET` | relayer, keeper, demo controls, agent | or `stellar keys` identities `relayer`, `keeper`, `agent` |
| `ADMIN_SECRET`, `TENANT_SECRET`, `LANDLORD_SECRET` | `pnpm demo:reset`, scripts only | never on the web server |
| `DEMO_MODE` | demo controls, guided tour, sandbox faucet | `true` on the hosted demo |
| `TW_API_URL`, `TW_API_KEY` | Trustless Work escrows | dev API key from the TW BackOffice |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` | agent explanations | no key = template text; the LLM never produces numbers |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_REPEAT_SECS`, `APP_URL` | shortfall alerts | optional |
| `KEEPER_HEARTBEAT_SECS`, `RELAYER_FLOAT_USDC` | keeper, sandbox faucet | defaults work |

### Host the live demo (Railway)

The root `Dockerfile` runs web + relayer + keeper in one container (`scripts/railway-start.sh`); they share `logs/`,
so give the service one volume.
1. Railway → New project → Deploy from GitHub repo → this repo. It builds the root `Dockerfile`.
2. Service → Variables: everything in `.env.example` you use, at least `RELAYER_SECRET`,
   `KEEPER_SECRET`, `AGENT_SECRET`, `DEMO_MODE=true`, `REFLECTOR_FX_MAINNET`, `REFLECTOR_FX_TESTNET`,
   `USDC_TESTNET`, `USDC_ISSUER`. Never `ADMIN_SECRET`, `TENANT_SECRET` or `LANDLORD_SECRET`
   (the start script unsets them anyway).
3. Service → right-click → Attach volume, mount path `/app/logs`.
4. Settings → Networking → Generate Domain; Settings → Healthcheck path `/api/health`.
5. Set `APP_URL` to the generated `https://….up.railway.app` (Telegram alert links), redeploy.

`GET /api/health` and the dashboard header show whether the keeper and relayer are running.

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

## Repository layout

```
rentstar/
├── contracts/            # Soroban (Rust workspace)
│   ├── vault/            # RentstarVault — obligations, ladder invariant, pay()
│   ├── price_adapter/    # PriceAdapter — median-of-5, staleness, SEP-40 client
│   ├── mock_oracle/      # MockSep40Oracle — testnet FX mirror + "FX shock"
│   └── mock_yield/       # MockYieldPool — deterministic yield for demo
├── packages/
│   ├── engine/           # Cash ladder + FX stress engine (TS, pure functions)
│   └── bindings/         # generated TS contract clients
├── apps/web/             # Next.js dashboard + API route handlers + AI agent (lib/agent)
├── scripts/              # deploy, seed, relayer (Reflector mainnet → mock), keeper, smoke, e2e
├── deployments/          # testnet.json: deployed addresses (source of truth)
└── Dockerfile            # hosted demo: web + relayer + keeper in one container
```

## License

MIT
