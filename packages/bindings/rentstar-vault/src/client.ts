import {Config, LadderRow, Obligation, AgentParams, ContractEvent} from './types.js';
import {Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address, xdr} from '@stellar/stellar-sdk';

export interface Client {
  /**
   * `ledger.timestamp + time_offset`.
   */
  now(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  /**
   * Anyone (keeper). docs/02 §5.4: pays occurrence `paid_count` at the oracle price, rounded
   * up, no haircut, to the registered payee; recalls from adapters if liquid is short.
   * Not blocked by the breaker. No ladder check: paying settles the very occurrence the
   * reserve was held for, and rent must not fail because of an unrelated shortfall.
   */
  pay(args: { id: number }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Once. Validates floors <= values. `demo_mode` can never change afterwards.
   */
  init(args: { cfg: Config }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  config(options?: MethodOptions): Promise<AssembledTransaction<Config>>;
  /**
   * Unpaid occurrences due within `days` (overdue included), grouped by obligation in
   * due order per obligation (not globally sorted). Uses `price_unchecked` so the UI still
   * renders with a stale price.
   */
  ladder(args: { days: number }, options?: MethodOptions): Promise<AssembledTransaction<Array<LadderRow>>>;
  liquid(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  /**
   * Owner or agent (`caller`). Not blocked by the breaker. Raises liquid, so no ladder check.
   */
  recall(args: { caller: string | Address; adapter: string | Address; amount: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  breaker(options?: MethodOptions): Promise<AssembledTransaction<boolean>>;
  deposit(args: { amount: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  adapters(options?: MethodOptions): Promise<AssembledTransaction<Array<string>>>;
  deployed(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  /**
   * Owner withdraws excess only: ends with `assert_ladder`.
   */
  withdraw(args: { amount: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Anyone. If liquid < required: recall shortfall + 1% from adapters in order (paused ones
   * skipped, never deploys); if still short emit TopUpRequired{shortfall, first_due}.
   * Not blocked by the breaker. Always extends the TTL of the instance and active obligations.
   */
  rebalance(options?: MethodOptions): Promise<AssembledTransaction<void>>;
  set_agent(args: { agent: string | Address | null }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  obligation(args: { id: number }, options?: MethodOptions): Promise<AssembledTransaction<Obligation | null>>;
  /**
   * Owner only. All params validated against the floors; ends with `assert_ladder`.
   */
  set_policy(args: { horizon_secs: bigint; haircut_bps: number; buffer: bigint; max_deploy_bps: number }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Owner. Allow-list of at most 3; adding an existing adapter is a no-op.
   */
  add_adapter(args: { adapter: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Every obligation ever added (active, completed, cancelled), by id.
   */
  obligations(options?: MethodOptions): Promise<AssembledTransaction<Array<Obligation>>>;
  /**
   * Demo clock offset in seconds (`now() - ledger.timestamp`); 0 outside demo mode.
   */
  time_offset(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  total_assets(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  /**
   * Owner or agent. `caller` must sign and be one of them (else NotAuthorized).
   * Blocks deploy only (pay/recall/rebalance keep working).
   */
  trip_breaker(args: { caller: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Agent only. Params >= floors (BelowFloor); adapters allow-listed; apply horizon/haircut,
   * then optional recall, then optional deploy (same checks as deploy_excess); ends with
   * assert_ladder; emits ("agent", agent) -> AgentParams.
   */
  agent_execute(args: { p: AgentParams }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  demo_operator(options?: MethodOptions): Promise<AssembledTransaction<string | null>>;
  /**
   * Owner or agent (`caller`). Check order (docs/02 §5.2): breaker, yield_enabled, allow-list,
   * paused, fresh price, exposure, transfer, assert_ladder.
   */
  deploy_excess(args: { caller: string | Address; adapter: string | Address; amount: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  reset_breaker(options?: MethodOptions): Promise<AssembledTransaction<void>>;
  add_obligation(args: { payee: string | Address; currency: string; amount_local: bigint; local_decimals: number; first_due: bigint; interval_secs: bigint; count: number; indexation_bps: number; memo: string }, options?: MethodOptions): Promise<AssembledTransaction<number>>;
  /**
   * Owner. Only when the vault's balance in it is 0 (else AdapterNotEmpty).
   */
  remove_adapter(args: { adapter: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * demo_mode only, monotonic (equal allowed). `caller` must be the owner or the demo operator
   * (`set_demo_operator`), so a demo server can time-travel without holding the owner's key.
   */
  set_time_offset(args: { caller: string | Address; secs: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  required_reserve(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  /**
   * Owner and payee must both sign. Active only (Completed -> AlreadyCompleted).
   */
  cancel_obligation(args: { id: number }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Owner, demo_mode only. `None` removes the operator. The operator can only move the demo clock.
   */
  set_demo_operator(args: { operator: string | Address | null }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAAAAAAACFgbGVkZ2VyLnRpbWVzdGFtcCArIHRpbWVfb2Zmc2V0YC4AAAAAAAADbm93AAAAAAAAAAABAAAABg==", "AAAAAAAAAVBBbnlvbmUgKGtlZXBlcikuIGRvY3MvMDIgwqc1LjQ6IHBheXMgb2NjdXJyZW5jZSBgcGFpZF9jb3VudGAgYXQgdGhlIG9yYWNsZSBwcmljZSwgcm91bmRlZAp1cCwgbm8gaGFpcmN1dCwgdG8gdGhlIHJlZ2lzdGVyZWQgcGF5ZWU7IHJlY2FsbHMgZnJvbSBhZGFwdGVycyBpZiBsaXF1aWQgaXMgc2hvcnQuCk5vdCBibG9ja2VkIGJ5IHRoZSBicmVha2VyLiBObyBsYWRkZXIgY2hlY2s6IHBheWluZyBzZXR0bGVzIHRoZSB2ZXJ5IG9jY3VycmVuY2UgdGhlCnJlc2VydmUgd2FzIGhlbGQgZm9yLCBhbmQgcmVudCBtdXN0IG5vdCBmYWlsIGJlY2F1c2Ugb2YgYW4gdW5yZWxhdGVkIHNob3J0ZmFsbC4AAAADcGF5AAAAAAEAAAAAAAAAAmlkAAAAAAAEAAAAAA==", "AAAAAAAAAEpPbmNlLiBWYWxpZGF0ZXMgZmxvb3JzIDw9IHZhbHVlcy4gYGRlbW9fbW9kZWAgY2FuIG5ldmVyIGNoYW5nZSBhZnRlcndhcmRzLgAAAAAABGluaXQAAAABAAAAAAAAAANjZmcAAAAH0AAAAAZDb25maWcAAAAAAAA=", "AAAAAAAAAAAAAAAGY29uZmlnAAAAAAAAAAAAAQAAB9AAAAAGQ29uZmlnAAA=", "AAAAAAAAAMRVbnBhaWQgb2NjdXJyZW5jZXMgZHVlIHdpdGhpbiBgZGF5c2AgKG92ZXJkdWUgaW5jbHVkZWQpLCBncm91cGVkIGJ5IG9ibGlnYXRpb24gaW4KZHVlIG9yZGVyIHBlciBvYmxpZ2F0aW9uIChub3QgZ2xvYmFsbHkgc29ydGVkKS4gVXNlcyBgcHJpY2VfdW5jaGVja2VkYCBzbyB0aGUgVUkgc3RpbGwKcmVuZGVycyB3aXRoIGEgc3RhbGUgcHJpY2UuAAAABmxhZGRlcgAAAAAAAQAAAAAAAAAEZGF5cwAAAAQAAAABAAAD6gAAB9AAAAAJTGFkZGVyUm93AAAA", "AAAAAAAAAAAAAAAGbGlxdWlkAAAAAAAAAAAAAQAAAAs=", "AAAAAAAAAFlPd25lciBvciBhZ2VudCAoYGNhbGxlcmApLiBOb3QgYmxvY2tlZCBieSB0aGUgYnJlYWtlci4gUmFpc2VzIGxpcXVpZCwgc28gbm8gbGFkZGVyIGNoZWNrLgAAAAAAAAZyZWNhbGwAAAAAAAMAAAAAAAAABmNhbGxlcgAAAAAAEwAAAAAAAAAHYWRhcHRlcgAAAAATAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAA", "AAAAAAAAAAAAAAAHYnJlYWtlcgAAAAAAAAAAAQAAAAE=", "AAAAAAAAAAAAAAAHZGVwb3NpdAAAAAABAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAA", "AAAAAAAAAAAAAAAIYWRhcHRlcnMAAAAAAAAAAQAAA+oAAAAT", "AAAAAAAAAAAAAAAIZGVwbG95ZWQAAAAAAAAAAQAAAAs=", "AAAAAAAAADdPd25lciB3aXRoZHJhd3MgZXhjZXNzIG9ubHk6IGVuZHMgd2l0aCBgYXNzZXJ0X2xhZGRlcmAuAAAAAAh3aXRoZHJhdwAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAA=", "AAAAAAAAAQRBbnlvbmUuIElmIGxpcXVpZCA8IHJlcXVpcmVkOiByZWNhbGwgc2hvcnRmYWxsICsgMSUgZnJvbSBhZGFwdGVycyBpbiBvcmRlciAocGF1c2VkIG9uZXMKc2tpcHBlZCwgbmV2ZXIgZGVwbG95cyk7IGlmIHN0aWxsIHNob3J0IGVtaXQgVG9wVXBSZXF1aXJlZHtzaG9ydGZhbGwsIGZpcnN0X2R1ZX0uCk5vdCBibG9ja2VkIGJ5IHRoZSBicmVha2VyLiBBbHdheXMgZXh0ZW5kcyB0aGUgVFRMIG9mIHRoZSBpbnN0YW5jZSBhbmQgYWN0aXZlIG9ibGlnYXRpb25zLgAAAAlyZWJhbGFuY2UAAAAAAAAAAAAAAA==", "AAAAAAAAAAAAAAAJc2V0X2FnZW50AAAAAAAAAQAAAAAAAAAFYWdlbnQAAAAAAAPoAAAAEwAAAAA=", "AAAAAAAAAAAAAAAKb2JsaWdhdGlvbgAAAAAAAQAAAAAAAAACaWQAAAAAAAQAAAABAAAD6AAAB9AAAAAKT2JsaWdhdGlvbgAA", "AAAAAAAAAE9Pd25lciBvbmx5LiBBbGwgcGFyYW1zIHZhbGlkYXRlZCBhZ2FpbnN0IHRoZSBmbG9vcnM7IGVuZHMgd2l0aCBgYXNzZXJ0X2xhZGRlcmAuAAAAAApzZXRfcG9saWN5AAAAAAAEAAAAAAAAAAxob3Jpem9uX3NlY3MAAAAGAAAAAAAAAAtoYWlyY3V0X2JwcwAAAAAEAAAAAAAAAAZidWZmZXIAAAAAAAsAAAAAAAAADm1heF9kZXBsb3lfYnBzAAAAAAAEAAAAAA==", "AAAAAAAAAEZPd25lci4gQWxsb3ctbGlzdCBvZiBhdCBtb3N0IDM7IGFkZGluZyBhbiBleGlzdGluZyBhZGFwdGVyIGlzIGEgbm8tb3AuAAAAAAALYWRkX2FkYXB0ZXIAAAAAAQAAAAAAAAAHYWRhcHRlcgAAAAATAAAAAA==", "AAAAAAAAAEJFdmVyeSBvYmxpZ2F0aW9uIGV2ZXIgYWRkZWQgKGFjdGl2ZSwgY29tcGxldGVkLCBjYW5jZWxsZWQpLCBieSBpZC4AAAAAAAtvYmxpZ2F0aW9ucwAAAAAAAAAAAQAAA+oAAAfQAAAACk9ibGlnYXRpb24AAA==", "AAAAAAAAAE9EZW1vIGNsb2NrIG9mZnNldCBpbiBzZWNvbmRzIChgbm93KCkgLSBsZWRnZXIudGltZXN0YW1wYCk7IDAgb3V0c2lkZSBkZW1vIG1vZGUuAAAAAAt0aW1lX29mZnNldAAAAAAAAAAAAQAAAAY=", "AAAAAAAAAAAAAAAMdG90YWxfYXNzZXRzAAAAAAAAAAEAAAAL", "AAAAAAAAAINPd25lciBvciBhZ2VudC4gYGNhbGxlcmAgbXVzdCBzaWduIGFuZCBiZSBvbmUgb2YgdGhlbSAoZWxzZSBOb3RBdXRob3JpemVkKS4KQmxvY2tzIGRlcGxveSBvbmx5IChwYXkvcmVjYWxsL3JlYmFsYW5jZSBrZWVwIHdvcmtpbmcpLgAAAAAMdHJpcF9icmVha2VyAAAAAQAAAAAAAAAGY2FsbGVyAAAAAAATAAAAAA==", "AAAAAAAAAONBZ2VudCBvbmx5LiBQYXJhbXMgPj0gZmxvb3JzIChCZWxvd0Zsb29yKTsgYWRhcHRlcnMgYWxsb3ctbGlzdGVkOyBhcHBseSBob3Jpem9uL2hhaXJjdXQsCnRoZW4gb3B0aW9uYWwgcmVjYWxsLCB0aGVuIG9wdGlvbmFsIGRlcGxveSAoc2FtZSBjaGVja3MgYXMgZGVwbG95X2V4Y2Vzcyk7IGVuZHMgd2l0aAphc3NlcnRfbGFkZGVyOyBlbWl0cyAoImFnZW50IiwgYWdlbnQpIC0+IEFnZW50UGFyYW1zLgAAAAANYWdlbnRfZXhlY3V0ZQAAAAAAAAEAAAAAAAAAAXAAAAAAAAfQAAAAC0FnZW50UGFyYW1zAAAAAAA=", "AAAAAAAAAAAAAAANZGVtb19vcGVyYXRvcgAAAAAAAAAAAAABAAAD6AAAABM=", "AAAAAAAAAJNPd25lciBvciBhZ2VudCAoYGNhbGxlcmApLiBDaGVjayBvcmRlciAoZG9jcy8wMiDCpzUuMik6IGJyZWFrZXIsIHlpZWxkX2VuYWJsZWQsIGFsbG93LWxpc3QsCnBhdXNlZCwgZnJlc2ggcHJpY2UsIGV4cG9zdXJlLCB0cmFuc2ZlciwgYXNzZXJ0X2xhZGRlci4AAAAADWRlcGxveV9leGNlc3MAAAAAAAADAAAAAAAAAAZjYWxsZXIAAAAAABMAAAAAAAAAB2FkYXB0ZXIAAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAA==", "AAAAAAAAAAAAAAANcmVzZXRfYnJlYWtlcgAAAAAAAAAAAAAA", "AAAAAAAAAAAAAAAOYWRkX29ibGlnYXRpb24AAAAAAAkAAAAAAAAABXBheWVlAAAAAAAAEwAAAAAAAAAIY3VycmVuY3kAAAARAAAAAAAAAAxhbW91bnRfbG9jYWwAAAALAAAAAAAAAA5sb2NhbF9kZWNpbWFscwAAAAAABAAAAAAAAAAJZmlyc3RfZHVlAAAAAAAABgAAAAAAAAANaW50ZXJ2YWxfc2VjcwAAAAAAAAYAAAAAAAAABWNvdW50AAAAAAAABAAAAAAAAAAOaW5kZXhhdGlvbl9icHMAAAAAAAQAAAAAAAAABG1lbW8AAAAQAAAAAQAAAAQ=", "AAAAAAAAAEdPd25lci4gT25seSB3aGVuIHRoZSB2YXVsdCdzIGJhbGFuY2UgaW4gaXQgaXMgMCAoZWxzZSBBZGFwdGVyTm90RW1wdHkpLgAAAAAOcmVtb3ZlX2FkYXB0ZXIAAAAAAAEAAAAAAAAAB2FkYXB0ZXIAAAAAEwAAAAA=", "AAAAAAAAALNkZW1vX21vZGUgb25seSwgbW9ub3RvbmljIChlcXVhbCBhbGxvd2VkKS4gYGNhbGxlcmAgbXVzdCBiZSB0aGUgb3duZXIgb3IgdGhlIGRlbW8gb3BlcmF0b3IKKGBzZXRfZGVtb19vcGVyYXRvcmApLCBzbyBhIGRlbW8gc2VydmVyIGNhbiB0aW1lLXRyYXZlbCB3aXRob3V0IGhvbGRpbmcgdGhlIG93bmVyJ3Mga2V5LgAAAAAPc2V0X3RpbWVfb2Zmc2V0AAAAAAIAAAAAAAAABmNhbGxlcgAAAAAAEwAAAAAAAAAEc2VjcwAAAAYAAAAA", "AAAAAAAAAAAAAAAQcmVxdWlyZWRfcmVzZXJ2ZQAAAAAAAAABAAAACw==", "AAAAAAAAAExPd25lciBhbmQgcGF5ZWUgbXVzdCBib3RoIHNpZ24uIEFjdGl2ZSBvbmx5IChDb21wbGV0ZWQgLT4gQWxyZWFkeUNvbXBsZXRlZCkuAAAAEWNhbmNlbF9vYmxpZ2F0aW9uAAAAAAAAAQAAAAAAAAACaWQAAAAAAAQAAAAA", "AAAAAAAAAF5Pd25lciwgZGVtb19tb2RlIG9ubHkuIGBOb25lYCByZW1vdmVzIHRoZSBvcGVyYXRvci4gVGhlIG9wZXJhdG9yIGNhbiBvbmx5IG1vdmUgdGhlIGRlbW8gY2xvY2suAAAAAAARc2V0X2RlbW9fb3BlcmF0b3IAAAAAAAABAAAAAAAAAAhvcGVyYXRvcgAAA+gAAAATAAAAAA==", "AAAABQAAAAAAAAAAAAAABFBhaWQAAAABAAAABHBhaWQAAAAGAAAAAAAAAAJpZAAAAAAABAAAAAEAAAAAAAAAAWsAAAAAAAAEAAAAAAAAAAAAAAAEdXNkYwAAAAsAAAAAAAAAAAAAAAVwcmljZQAAAAAAAAsAAAAAAAAAAAAAAANkdWUAAAAABgAAAAAAAAAAAAAAB3BhaWRfYXQAAAAABgAAAAAAAAAB", "AAAAAQAAAEZTdG9yZWQgY29uZmlnOyBhbHNvIHRoZSBgaW5pdGAgYXJndW1lbnQgKGRvY3MvMDIgY2FsbHMgaXQgSW5pdENvbmZpZykuAAAAAAAAAAAABkNvbmZpZwAAAAAADQAAAAAAAAAFYWdlbnQAAAAAAAPoAAAAEwAAAAAAAAAGYnVmZmVyAAAAAAALAAAAAAAAAAlkZW1vX21vZGUAAAAAAAABAAAAAAAAAAtoYWlyY3V0X2JwcwAAAAAEAAAAAAAAAAxob3Jpem9uX3NlY3MAAAAGAAAAAAAAAA5tYXhfZGVwbG95X2JwcwAAAAAABAAAAAAAAAAPbWluX2hhaXJjdXRfYnBzAAAAAAQAAAAAAAAAEG1pbl9ob3Jpem9uX3NlY3MAAAAGAAAAAAAAAAVvd25lcgAAAAAAABMAAAAAAAAADXBheV9sZWFkX3NlY3MAAAAAAAAGAAAAAAAAAA1wcmljZV9hZGFwdGVyAAAAAAAAEwAAAAAAAAAEdXNkYwAAABMAAAAAAAAADXlpZWxkX2VuYWJsZWQAAAAAAAAB", "AAAAAgAAAAAAAAAAAAAABlN0YXR1cwAAAAAAAwAAAAAAAAAAAAAABkFjdGl2ZQAAAAAAAAAAAAAAAAAJQ29tcGxldGVkAAAAAAAAAAAAAAAAAAAJQ2FuY2VsbGVkAAAA", "AAAABQAAAAAAAAAAAAAACERlcGxveWVkAAAAAQAAAAZkZXBsb3kAAAAAAAIAAAAAAAAAB2FkYXB0ZXIAAAAAEwAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAA", "AAAABQAAAAAAAAAAAAAACFJlY2FsbGVkAAAAAQAAAAZyZWNhbGwAAAAAAAIAAAAAAAAAB2FkYXB0ZXIAAAAAEwAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAA", "AAAAAQAAACRPbmUgdW5wYWlkIG9jY3VycmVuY2UsIGZvciBVSS90ZXN0cy4AAAAAAAAACUxhZGRlclJvdwAAAAAAAAYAAAAAAAAAA2R1ZQAAAAAGAAAAAAAAAAJpZAAAAAAABAAAAAAAAAAKaW5faG9yaXpvbgAAAAAAAQAAAAAAAAABawAAAAAAAAQAAABPYHVzZGNgIHdpdGggdGhlIGhhaXJjdXQgYXBwbGllZCAod2hhdCB0aGUgcmVzZXJ2ZSBob2xkcyBpZiBpbnNpZGUgdGhlIGhvcml6b24pLgAAAAAHcmVzZXJ2ZQAAAAALAAAAOVVTREMgdG8gcGF5IGF0IHRoZSBjdXJyZW50ICh1bmNoZWNrZWQpIHByaWNlLCBubyBoYWlyY3V0LgAAAAAAAAR1c2RjAAAACw==", "AAAABQAAAAAAAAAAAAAACURlcG9zaXRlZAAAAAAAAAEAAAAHZGVwb3NpdAAAAAACAAAAAAAAAAVvd25lcgAAAAAAABMAAAABAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAA==", "AAAABQAAAAAAAAAAAAAACVBvbGljeVNldAAAAAAAAAEAAAAGcG9saWN5AAAAAAAEAAAAAAAAAAxob3Jpem9uX3NlY3MAAAAGAAAAAAAAAAAAAAALaGFpcmN1dF9icHMAAAAABAAAAAAAAAAAAAAABmJ1ZmZlcgAAAAAACwAAAAAAAAAAAAAADm1heF9kZXBsb3lfYnBzAAAAAAAEAAAAAAAAAAE=", "AAAABQAAAAAAAAAAAAAACVdpdGhkcmF3bgAAAAAAAAEAAAAId2l0aGRyYXcAAAACAAAAAAAAAAVvd25lcgAAAAAAABMAAAABAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAA==", "AAAAAQAAAAAAAAAAAAAACk9ibGlnYXRpb24AAAAAAA0AAAAAAAAADGFtb3VudF9sb2NhbAAAAAsAAAAAAAAABWNvdW50AAAAAAAABAAAAAAAAAAKY3JlYXRlZF9hdAAAAAAABgAAAAAAAAAIY3VycmVuY3kAAAARAAAAAAAAAAlmaXJzdF9kdWUAAAAAAAAGAAAAAAAAAAJpZAAAAAAABAAAADRQZXIgY29udHJhY3QgeWVhciwgY291bnRlZCBmcm9tIGZpcnN0X2R1ZSAoVFIgbW9kZSkuAAAADmluZGV4YXRpb25fYnBzAAAAAAAEAAAANDAgPSBvbmUtdGltZSAoY291bnQgbXVzdCBiZSAxKTsgb3RoZXJ3aXNlID49IDcgZGF5cy4AAAANaW50ZXJ2YWxfc2VjcwAAAAAAAAYAAAAAAAAADmxvY2FsX2RlY2ltYWxzAAAAAAAEAAAAAAAAAARtZW1vAAAAEAAAAAAAAAAKcGFpZF9jb3VudAAAAAAABAAAAAAAAAAFcGF5ZWUAAAAAAAATAAAAAAAAAAZzdGF0dXMAAAAAB9AAAAAGU3RhdHVzAAA=", "AAAABQAAAAAAAAAAAAAACkJyZWFrZXJTZXQAAAAAAAEAAAAHYnJlYWtlcgAAAAABAAAAAAAAAAJvbgAAAAAAAQAAAAAAAAAA", "AAAAAQAAAQBBZ2VudCBwcm9wb3NhbCBhcHBsaWVkIGJ5IGBhZ2VudF9leGVjdXRlYCAoZG9jcy8wMiDCpzUuMikuIFRoZSBzcGVjJ3MKYGRlcGxveS9yZWNhbGw6IE9wdGlvbjwoQWRkcmVzcywgaTEyOCk+YCBpcyBmbGF0dGVuZWQgKE9wdGlvbjx0dXBsZS9zdHJ1Y3Q+IGZpZWxkcyBjYW5ub3QgYmUKY29udmVydGVkIHRvIFhEUiBpbiBTREsgdGVzdHV0aWxzKTogYCpfYWRhcHRlciA9IE5vbmVgIG1lYW5zIG5vIG1vdmU7IGFtb3VudCBpcyB0aGVuIGlnbm9yZWQuAAAAAAAAAAtBZ2VudFBhcmFtcwAAAAAGAAAAAAAAAA5kZXBsb3lfYWRhcHRlcgAAAAAD6AAAABMAAAAAAAAADWRlcGxveV9hbW91bnQAAAAAAAALAAAAAAAAAAtoYWlyY3V0X2JwcwAAAAAEAAAAAAAAAAxob3Jpem9uX3NlY3MAAAAGAAAAAAAAAA5yZWNhbGxfYWRhcHRlcgAAAAAD6AAAABMAAAAAAAAADXJlY2FsbF9hbW91bnQAAAAAAAAL", "AAAABQAAAAAAAAAAAAAADUFnZW50RXhlY3V0ZWQAAAAAAAABAAAABWFnZW50AAAAAAAAAgAAAAAAAAAFYWdlbnQAAAAAAAATAAAAAQAAAAAAAAAGcGFyYW1zAAAAAAfQAAAAC0FnZW50UGFyYW1zAAAAAAAAAAAA", "AAAABQAAAGBgZmlyc3RfZHVlYCA9IGVhcmxpZXN0IHVucGFpZCBvY2N1cnJlbmNlIGluc2lkZSB0aGUgaG9yaXpvbiAoMCBpZiB0aGUgc2hvcnRmYWxsIGlzIGJ1ZmZlciBvbmx5KS4AAAAAAAAADVRvcFVwUmVxdWlyZWQAAAAAAAABAAAABXRvcHVwAAAAAAAAAgAAAAAAAAAJc2hvcnRmYWxsAAAAAAAACwAAAAAAAAAAAAAACWZpcnN0X2R1ZQAAAAAAAAYAAAAAAAAAAQ==", "AAAABQAAAAAAAAAAAAAAD09ibGlnYXRpb25BZGRlZAAAAAABAAAABm9iX2FkZAAAAAAAAgAAAAAAAAACaWQAAAAAAAQAAAABAAAAAAAAAApvYmxpZ2F0aW9uAAAAAAfQAAAACk9ibGlnYXRpb24AAAAAAAAAAAAA", "AAAABQAAAAAAAAAAAAAAE09ibGlnYXRpb25DYW5jZWxsZWQAAAAAAQAAAAlvYl9jYW5jZWwAAAAAAAABAAAAAAAAAAJpZAAAAAAABAAAAAEAAAAC", "AAAABAAAAKBPbmUgZXJyb3IgZW51bSBmb3IgZXZlcnkgUmVudHN0YXIgY29udHJhY3Qgc28gY29kZXMgbWVhbiB0aGUgc2FtZSB0aGluZyBldmVyeXdoZXJlLgoxLi49MjAgYXJlIGV4YWN0bHkgZG9jcy8wMiDCpzUuNS4gMjErIGFyZSBhZGRpdGlvbnMgKGRvY3VtZW50ZWQgaW4gZG9jcy8wMikuAAAAAAAAAAVFcnJvcgAAAAAAABYAAAAAAAAAEkFscmVhZHlJbml0aWFsaXplZAAAAAAAAQAAAAAAAAANTm90QXV0aG9yaXplZAAAAAAAAAIAAAAAAAAADExhZGRlckJyZWFjaAAAAAMAAAAAAAAAEFByaWNlVW5hdmFpbGFibGUAAAAEAAAAAAAAAApTdGFsZVByaWNlAAAAAAAFAAAAAAAAABFBZGFwdGVyTm90QWxsb3dlZAAAAAAAAAYAAAAAAAAADUFkYXB0ZXJQYXVzZWQAAAAAAAAHAAAAAAAAAAlCcmVha2VyT24AAAAAAAAIAAAAAAAAAA1ZaWVsZERpc2FibGVkAAAAAAAACQAAAAAAAAANRXhwb3N1cmVMaW1pdAAAAAAAAAoAAAAAAAAACkJlbG93Rmxvb3IAAAAAAAsAAAAAAAAABk5vdER1ZQAAAAAADAAAAAAAAAAQQWxyZWFkeUNvbXBsZXRlZAAAAA0AAAAAAAAAFUluc3VmZmljaWVudExpcXVpZGl0eQAAAAAAAA4AAAAAAAAAElRvb01hbnlPYmxpZ2F0aW9ucwAAAAAADwAAAAAAAAARSW52YWxpZE9ibGlnYXRpb24AAAAAAAAQAAAAAAAAAAtOb3REZW1vTW9kZQAAAAARAAAAAAAAAAxNYXRoT3ZlcmZsb3cAAAASAAAAAAAAABJUaW1lT2Zmc2V0RGVjcmVhc2UAAAAAABMAAAAAAAAAD0FkYXB0ZXJOb3RFbXB0eQAAAAAUAAAAU01vY2tTZXA0ME9yYWNsZTogcHJpY2UgPD0gMCwgb3IgdGltZXN0YW1wIG5vdCBuZXdlciB0aGFuIHRoZSBhc3NldCdzIGxhdGVzdCByZWNvcmQuAAAAAAxJbnZhbGlkUHJpY2UAAAAVAAAANlRva2VuIGFtb3VudCA8PSAwIHdoZXJlIGEgcG9zaXRpdmUgYW1vdW50IGlzIHJlcXVpcmVkLgAAAAAADUludmFsaWRBbW91bnQAAAAAAAAW"]),
      options
    );
  }

   static deploy<T = Client>(options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options);
  }
  public readonly fromJson = {
    now : this.txFromJson<bigint>,  pay : this.txFromJson<void>,  init : this.txFromJson<void>,  config : this.txFromJson<Config>,  ladder : this.txFromJson<Array<LadderRow>>,  liquid : this.txFromJson<bigint>,  recall : this.txFromJson<void>,  breaker : this.txFromJson<boolean>,  deposit : this.txFromJson<void>,  adapters : this.txFromJson<Array<string>>,  deployed : this.txFromJson<bigint>,  withdraw : this.txFromJson<void>,  rebalance : this.txFromJson<void>,  set_agent : this.txFromJson<void>,  obligation : this.txFromJson<Obligation | null>,  set_policy : this.txFromJson<void>,  add_adapter : this.txFromJson<void>,  obligations : this.txFromJson<Array<Obligation>>,  time_offset : this.txFromJson<bigint>,  total_assets : this.txFromJson<bigint>,  trip_breaker : this.txFromJson<void>,  agent_execute : this.txFromJson<void>,  demo_operator : this.txFromJson<string | null>,  deploy_excess : this.txFromJson<void>,  reset_breaker : this.txFromJson<void>,  add_obligation : this.txFromJson<number>,  remove_adapter : this.txFromJson<void>,  set_time_offset : this.txFromJson<void>,  required_reserve : this.txFromJson<bigint>,  cancel_obligation : this.txFromJson<void>,  set_demo_operator : this.txFromJson<void>
  };

  /** @deprecated Use fromJson instead. */
  public readonly fromJSON = this.fromJson;

  /**
   * Parse a raw contract event (topics + data) into a typed {@link ContractEvent}.
   */
  parseEvent(topics: xdr.ScVal[] | string[], data: xdr.ScVal | string): ContractEvent | undefined {
    return this.spec.parseEvent(topics, data) as ContractEvent | undefined;
  }
  /**
   * Build a topics filter row for the "Paid" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  paidEventFilter(topicValues?: { id?: number }): string[] {
    return this.spec.eventTopicFilter("Paid", topicValues);
  }
  /**
   * Build a topics filter row for the "Deployed" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  deployedEventFilter(topicValues?: { adapter?: string | Address }): string[] {
    return this.spec.eventTopicFilter("Deployed", topicValues);
  }
  /**
   * Build a topics filter row for the "Recalled" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  recalledEventFilter(topicValues?: { adapter?: string | Address }): string[] {
    return this.spec.eventTopicFilter("Recalled", topicValues);
  }
  /**
   * Build a topics filter row for the "Deposited" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  depositedEventFilter(topicValues?: { owner?: string | Address }): string[] {
    return this.spec.eventTopicFilter("Deposited", topicValues);
  }
  /**
   * Build a topics filter row for the "PolicySet" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  policySetEventFilter(): string[] {
    return this.spec.eventTopicFilter("PolicySet");
  }
  /**
   * Build a topics filter row for the "Withdrawn" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  withdrawnEventFilter(topicValues?: { owner?: string | Address }): string[] {
    return this.spec.eventTopicFilter("Withdrawn", topicValues);
  }
  /**
   * Build a topics filter row for the "BreakerSet" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  breakerSetEventFilter(): string[] {
    return this.spec.eventTopicFilter("BreakerSet");
  }
  /**
   * Build a topics filter row for the "AgentExecuted" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  agentExecutedEventFilter(topicValues?: { agent?: string | Address }): string[] {
    return this.spec.eventTopicFilter("AgentExecuted", topicValues);
  }
  /**
   * Build a topics filter row for the "TopUpRequired" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  topUpRequiredEventFilter(): string[] {
    return this.spec.eventTopicFilter("TopUpRequired");
  }
  /**
   * Build a topics filter row for the "ObligationAdded" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  obligationAddedEventFilter(topicValues?: { id?: number }): string[] {
    return this.spec.eventTopicFilter("ObligationAdded", topicValues);
  }
  /**
   * Build a topics filter row for the "ObligationCancelled" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  obligationCancelledEventFilter(topicValues?: { id?: number }): string[] {
    return this.spec.eventTopicFilter("ObligationCancelled", topicValues);
  }
}