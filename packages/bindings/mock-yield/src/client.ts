import {Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address} from '@stellar/stellar-sdk';

export interface Client {
  now(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  /**
   * Once.
   */
  init(args: { admin: string | Address; usdc: string | Address; apy_bps: number }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  pause(options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * MOCK-ONLY demo-reset helper (docs/06 "USDC recycling"). Sends to the admin only the USDC
   * the pool does not owe: `token_balance − Σ depositor balances` (0 if negative).
   * It can never reduce what a depositor can withdraw. Returns the amount swept.
   */
  sweep(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  apy_bps(options?: MethodOptions): Promise<AssembledTransaction<number>>;
  balance(args: { of: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  deposit(args: { from: string | Address; amount: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Settles every depositor at the old APY first, so a change is never retroactive.
   */
  set_apy(args: { apy_bps: number }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  unpause(options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Reverts AdapterPaused if paused; InsufficientLiquidity if `amount` > balance or the pool
   * holds too little USDC (interest seed exhausted).
   */
  withdraw(args: { to: string | Address; amount: bigint }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  is_paused(options?: MethodOptions): Promise<AssembledTransaction<boolean>>;
  total_owed(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  /**
   * Demo time travel (admin, monotonic: equal allowed, lower -> TimeOffsetDecrease).
   * Keep equal to the vault's offset.
   */
  set_time_offset(args: { secs: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAAAAAAAAAAAAADbm93AAAAAAAAAAABAAAABg==", "AAAAAAAAAAVPbmNlLgAAAAAAAARpbml0AAAAAwAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAAR1c2RjAAAAEwAAAAAAAAAHYXB5X2JwcwAAAAAEAAAAAA==", "AAAAAAAAAAAAAAAFcGF1c2UAAAAAAAAAAAAAAA==", "AAAAAAAAAPdNT0NLLU9OTFkgZGVtby1yZXNldCBoZWxwZXIgKGRvY3MvMDYgIlVTREMgcmVjeWNsaW5nIikuIFNlbmRzIHRvIHRoZSBhZG1pbiBvbmx5IHRoZSBVU0RDCnRoZSBwb29sIGRvZXMgbm90IG93ZTogYHRva2VuX2JhbGFuY2Ug4oiSIM6jIGRlcG9zaXRvciBiYWxhbmNlc2AgKDAgaWYgbmVnYXRpdmUpLgpJdCBjYW4gbmV2ZXIgcmVkdWNlIHdoYXQgYSBkZXBvc2l0b3IgY2FuIHdpdGhkcmF3LiBSZXR1cm5zIHRoZSBhbW91bnQgc3dlcHQuAAAAAAVzd2VlcAAAAAAAAAAAAAABAAAACw==", "AAAAAAAAAAAAAAAHYXB5X2JwcwAAAAAAAAAAAQAAAAQ=", "AAAAAAAAAAAAAAAHYmFsYW5jZQAAAAABAAAAAAAAAAJvZgAAAAAAEwAAAAEAAAAL", "AAAAAAAAAAAAAAAHZGVwb3NpdAAAAAACAAAAAAAAAARmcm9tAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAA==", "AAAAAAAAAE9TZXR0bGVzIGV2ZXJ5IGRlcG9zaXRvciBhdCB0aGUgb2xkIEFQWSBmaXJzdCwgc28gYSBjaGFuZ2UgaXMgbmV2ZXIgcmV0cm9hY3RpdmUuAAAAAAdzZXRfYXB5AAAAAAEAAAAAAAAAB2FweV9icHMAAAAABAAAAAA=", "AAAAAAAAAAAAAAAHdW5wYXVzZQAAAAAAAAAAAA==", "AAAAAAAAAIlSZXZlcnRzIEFkYXB0ZXJQYXVzZWQgaWYgcGF1c2VkOyBJbnN1ZmZpY2llbnRMaXF1aWRpdHkgaWYgYGFtb3VudGAgPiBiYWxhbmNlIG9yIHRoZSBwb29sCmhvbGRzIHRvbyBsaXR0bGUgVVNEQyAoaW50ZXJlc3Qgc2VlZCBleGhhdXN0ZWQpLgAAAAAAAAh3aXRoZHJhdwAAAAIAAAAAAAAAAnRvAAAAAAATAAAAAAAAAAZhbW91bnQAAAAAAAsAAAABAAAACw==", "AAAAAAAAAAAAAAAJaXNfcGF1c2VkAAAAAAAAAAAAAAEAAAAB", "AAAAAAAAAAAAAAAKdG90YWxfb3dlZAAAAAAAAAAAAAEAAAAL", "AAAAAAAAAHJEZW1vIHRpbWUgdHJhdmVsIChhZG1pbiwgbW9ub3RvbmljOiBlcXVhbCBhbGxvd2VkLCBsb3dlciAtPiBUaW1lT2Zmc2V0RGVjcmVhc2UpLgpLZWVwIGVxdWFsIHRvIHRoZSB2YXVsdCdzIG9mZnNldC4AAAAAAA9zZXRfdGltZV9vZmZzZXQAAAAAAQAAAAAAAAAEc2VjcwAAAAYAAAAA", "AAAABAAAAKBPbmUgZXJyb3IgZW51bSBmb3IgZXZlcnkgUmVudHN0YXIgY29udHJhY3Qgc28gY29kZXMgbWVhbiB0aGUgc2FtZSB0aGluZyBldmVyeXdoZXJlLgoxLi49MjAgYXJlIGV4YWN0bHkgZG9jcy8wMiDCpzUuNS4gMjErIGFyZSBhZGRpdGlvbnMgKGRvY3VtZW50ZWQgaW4gZG9jcy8wMikuAAAAAAAAAAVFcnJvcgAAAAAAABYAAAAAAAAAEkFscmVhZHlJbml0aWFsaXplZAAAAAAAAQAAAAAAAAANTm90QXV0aG9yaXplZAAAAAAAAAIAAAAAAAAADExhZGRlckJyZWFjaAAAAAMAAAAAAAAAEFByaWNlVW5hdmFpbGFibGUAAAAEAAAAAAAAAApTdGFsZVByaWNlAAAAAAAFAAAAAAAAABFBZGFwdGVyTm90QWxsb3dlZAAAAAAAAAYAAAAAAAAADUFkYXB0ZXJQYXVzZWQAAAAAAAAHAAAAAAAAAAlCcmVha2VyT24AAAAAAAAIAAAAAAAAAA1ZaWVsZERpc2FibGVkAAAAAAAACQAAAAAAAAANRXhwb3N1cmVMaW1pdAAAAAAAAAoAAAAAAAAACkJlbG93Rmxvb3IAAAAAAAsAAAAAAAAABk5vdER1ZQAAAAAADAAAAAAAAAAQQWxyZWFkeUNvbXBsZXRlZAAAAA0AAAAAAAAAFUluc3VmZmljaWVudExpcXVpZGl0eQAAAAAAAA4AAAAAAAAAElRvb01hbnlPYmxpZ2F0aW9ucwAAAAAADwAAAAAAAAARSW52YWxpZE9ibGlnYXRpb24AAAAAAAAQAAAAAAAAAAtOb3REZW1vTW9kZQAAAAARAAAAAAAAAAxNYXRoT3ZlcmZsb3cAAAASAAAAAAAAABJUaW1lT2Zmc2V0RGVjcmVhc2UAAAAAABMAAAAAAAAAD0FkYXB0ZXJOb3RFbXB0eQAAAAAUAAAAU01vY2tTZXA0ME9yYWNsZTogcHJpY2UgPD0gMCwgb3IgdGltZXN0YW1wIG5vdCBuZXdlciB0aGFuIHRoZSBhc3NldCdzIGxhdGVzdCByZWNvcmQuAAAAAAxJbnZhbGlkUHJpY2UAAAAVAAAANlRva2VuIGFtb3VudCA8PSAwIHdoZXJlIGEgcG9zaXRpdmUgYW1vdW50IGlzIHJlcXVpcmVkLgAAAAAADUludmFsaWRBbW91bnQAAAAAAAAW"]),
      options
    );
  }

   static deploy<T = Client>(options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options);
  }
  public readonly fromJson = {
    now : this.txFromJson<bigint>,  init : this.txFromJson<void>,  pause : this.txFromJson<void>,  sweep : this.txFromJson<bigint>,  apy_bps : this.txFromJson<number>,  balance : this.txFromJson<bigint>,  deposit : this.txFromJson<void>,  set_apy : this.txFromJson<void>,  unpause : this.txFromJson<void>,  withdraw : this.txFromJson<bigint>,  is_paused : this.txFromJson<boolean>,  total_owed : this.txFromJson<bigint>,  set_time_offset : this.txFromJson<void>
  };

  /** @deprecated Use fromJson instead. */
  public readonly fromJSON = this.fromJson;

}