# Rentstar ⭐

**Rent and bills in pesos or lira, saved in USDC — guaranteed paid in full, on time.**
An obligation-aware vault on Stellar / Soroban.

> Hackathon: **Build Your Bridge** (Stellar Chile · Stellar Türkiye · Rise In), Dec 8–21, 2026 (deadline Dec 21, 09:59 ICT)
> Track: **DeFi & Savings**

---

## The problem

In Chile, Argentina and Türkiye people save in dollars but pay rent, tuition and bills in local currency.
Exchange rates move every day, so savings that were "enough" last month can come up short on the due date.
Existing savings apps pay what they can and mark the rest **Partial**.

## What Rentstar does

1. Register obligations in **local currency** (CLP, TRY, ARS…): rent, tuition, salary, invoices.
2. Deposit **USDC**. The vault prices every obligation with the **Reflector FX oracle** (SEP-40).
3. The contract enforces a **cash-ladder invariant**:
   `liquid USDC ≥ Σ obligations due within H days × FX × (1 + haircut) + buffer`.
   Only the true surplus can go to yield (Blend / mock pool).
4. On the due date **anyone** can call `pay()` → funds go to the landlord's **Trustless Work escrow**.
5. An **AI agent** proposes parameters and explains them — but any proposal that would underfund a bill is **rejected on-chain** (`LadderBreach`).
6. **FX stress test**: what if the peso strengthens 12% or the lira rent is indexed +31%?

> Rentstar doesn't promise yield. It promises your rent is **never late, never partial**.

## Stellar tools used

| Tool | Use |
|---|---|
| Soroban smart contracts (Rust) | `RentstarVault`, `PriceAdapter`, `MockSep40Oracle`, `MockYieldPool` |
| Reflector oracle (SEP-40, FX feed) | Local-currency → USD pricing |
| Trustless Work | Multi-release escrow: one milestone per rent month, deposit with dispute resolver |
| Blend v2 | Roadmap: real yield on surplus (demo uses `MockYieldPool`) |
| Stellar CLI, stellar-sdk (JS), Freighter / Stellar Wallets Kit | Deploy, bindings, signing |
| USDC on Stellar testnet | Settlement asset |

### Ecosystem tools used (hackathon bonus: 2+)
| Tool | Where in the code | Status |
|---|---|---|
| **Reflector** | `contracts/price_adapter`, `scripts/relayer.ts` | _TBD_ |
| **Trustless Work** | `apps/web/lib/tw`, obligation payee = escrow | _TBD_ |
| Cavos *or* Passkey Kit | seedless tenant/landlord onboarding (optional, pick one) | _TBD_ |
| ZK on Soroban | roadmap: "proof of on-time rent" without revealing amounts | not built |

Details: [docs/09_ECOSYSTEM_TOOLS.md](docs/09_ECOSYSTEM_TOOLS.md)

## Roadmap
- Reflector testnet/mainnet direct reads for all currencies; second oracle source
- Real yield on surplus via Blend
- UF (Chile) and TÜFE (Türkiye) indexation via relayer
- ZK "proof of on-time rent" for tenants without local credit history
- SCF application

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
├── scripts/              # deploy, seed, relayer (Reflector mainnet → mock), keeper, e2e
└── docs/                 # specs (start here)
```

## Docs

## Quick start

The contracts are already deployed on testnet (addresses below), so you can run the app without deploying anything.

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

**Host the live demo (Railway).** The root `Dockerfile` runs web + relayer + keeper in one container
(`scripts/railway-start.sh`); they share `logs/`, so give the service one volume.
1. Railway → New project → Deploy from GitHub repo → this repo. It builds the root `Dockerfile`.
2. Service → Variables: everything in `.env.example` you use, at least `RELAYER_SECRET`,
   `KEEPER_SECRET`, `AGENT_SECRET`, `DEMO_MODE=true`, `REFLECTOR_FX_MAINNET`, `REFLECTOR_FX_TESTNET`,
   `USDC_TESTNET`, `USDC_ISSUER`. Never `ADMIN_SECRET`, `TENANT_SECRET` or `LANDLORD_SECRET`
   (the start script unsets them anyway).
3. Service → right-click → Attach volume, mount path `/app/logs`.
4. Settings → Networking → Generate Domain; Settings → Healthcheck path `/api/health`.
5. Set `APP_URL` to the generated `https://….up.railway.app` (Telegram alert links), redeploy.

`GET /api/health` and the dashboard header show whether the keeper and relayer are running.

## Deployed contracts (testnet)

Deployed 2026-12-14 (ledger 6247750) with `pnpm demo:reset`; source of truth: [deployments/testnet.json](deployments/testnet.json). Smoke-tested with `pnpm smoke` (every contract function).

| Contract | Address | Explorer |
|---|---|---|
| RentstarVault (demo, Chile CLP) | `CDQPOEFTIAF6P4S7LUSR4R5GKNRHJIKI54NCXG4JWBG4V73ZSDNKACJF` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CDQPOEFTIAF6P4S7LUSR4R5GKNRHJIKI54NCXG4JWBG4V73ZSDNKACJF) |
| RentstarVault (Türkiye mode, TRY) | `CDYE7HD275LZCXWOIMYSNKKFAWBYP73DU4WC735NJWAO6XLTLLLK4IS6` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CDYE7HD275LZCXWOIMYSNKKFAWBYP73DU4WC735NJWAO6XLTLLLK4IS6) |
| PriceAdapter | `CBESB5NANXJ3U3WKACHFSRNXPT7TDPTXHLPKXWRFCO73EC5ZZXEIRYZZ` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CBESB5NANXJ3U3WKACHFSRNXPT7TDPTXHLPKXWRFCO73EC5ZZXEIRYZZ) |
| MockSep40Oracle (mock mirroring Reflector mainnet) | `CBMGPXFGO5NYVFN2AL22IT337RRX5HLKL3LUIOONPBZ4NYITFC326FZK` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CBMGPXFGO5NYVFN2AL22IT337RRX5HLKL3LUIOONPBZ4NYITFC326FZK) |
| MockYieldPool (mock) | `CCW5TSPNGHDRAQMTZ4V7I4O4LU53OV4YKLLH6AIY3HWQPQ36TBDLNQ6Z` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CCW5TSPNGHDRAQMTZ4V7I4O4LU53OV4YKLLH6AIY3HWQPQ36TBDLNQ6Z) |
| Reflector FX (testnet, ARS source) | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |
| USDC (Circle testnet SAC) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |

## Prior art & how we differ

Rinde (recurring bills from yield, but pays *Partial*), Local402 (local-currency pricing per request, no obligation over time),
Smart Treasury Account (policy treasury, no obligation forecasting). See [docs/00_OVERVIEW.md](docs/00_OVERVIEW.md#prior-art).

## License

MIT
