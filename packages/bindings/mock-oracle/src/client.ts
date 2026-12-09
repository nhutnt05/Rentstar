import {Asset, PriceData} from './types.js';
import {Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address} from '@stellar/stellar-sdk';

export interface Client {
  base(options?: MethodOptions): Promise<AssembledTransaction<Asset>>;
  /**
   * Once. Spec defaults: decimals = 14, resolution = 300 (pass them explicitly).
   */
  init(args: { admin: string | Address; base: Asset; decimals: number; resolution: number }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Exact match or the latest record with timestamp <= `timestamp`.
   */
  price(args: { asset: Asset; timestamp: bigint }, options?: MethodOptions): Promise<AssembledTransaction<PriceData | null>>;
  /**
   * Scales EVERY stored record of `asset` by `(10_000 + bps) / 10_000` (floor), then pushes
   * `last × (10_000 + bps) / 10_000` at ledger `now`. Scaling the history makes a median-of-5
   * reader (PriceAdapter) see the shock at once; later relayer pushes gradually replace it.
   * Mock-only behaviour, labelled in the UI.
   * Positive bps = local currency strengthens (USD per unit up => more USDC needed).
   */
  shock(args: { asset: Asset; bps: number }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  assets(options?: MethodOptions): Promise<AssembledTransaction<Array<Asset>>>;
  /**
   * Newest first, at most `records`.
   */
  prices(args: { asset: Asset; records: number }, options?: MethodOptions): Promise<AssembledTransaction<Array<PriceData> | null>>;
  decimals(options?: MethodOptions): Promise<AssembledTransaction<number>>;
  lastprice(args: { asset: Asset }, options?: MethodOptions): Promise<AssembledTransaction<PriceData | null>>;
  /**
   * Timestamp must be newer than the asset's latest record; price > 0 (else InvalidPrice).
   */
  set_price(args: { asset: Asset; price: bigint; timestamp: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  resolution(options?: MethodOptions): Promise<AssembledTransaction<number>>;
  last_timestamp(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAAAAAAAAAAAAAEYmFzZQAAAAAAAAABAAAH0AAAAAVBc3NldAAAAA==", "AAAAAAAAAExPbmNlLiBTcGVjIGRlZmF1bHRzOiBkZWNpbWFscyA9IDE0LCByZXNvbHV0aW9uID0gMzAwIChwYXNzIHRoZW0gZXhwbGljaXRseSkuAAAABGluaXQAAAAEAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAABGJhc2UAAAfQAAAABUFzc2V0AAAAAAAAAAAAAAhkZWNpbWFscwAAAAQAAAAAAAAACnJlc29sdXRpb24AAAAAAAQAAAAA", "AAAAAAAAAD9FeGFjdCBtYXRjaCBvciB0aGUgbGF0ZXN0IHJlY29yZCB3aXRoIHRpbWVzdGFtcCA8PSBgdGltZXN0YW1wYC4AAAAABXByaWNlAAAAAAAAAgAAAAAAAAAFYXNzZXQAAAAAAAfQAAAABUFzc2V0AAAAAAAAAAAAAAl0aW1lc3RhbXAAAAAAAAAGAAAAAQAAA+gAAAfQAAAACVByaWNlRGF0YQAAAA==", "AAAAAAAAAYRTY2FsZXMgRVZFUlkgc3RvcmVkIHJlY29yZCBvZiBgYXNzZXRgIGJ5IGAoMTBfMDAwICsgYnBzKSAvIDEwXzAwMGAgKGZsb29yKSwgdGhlbiBwdXNoZXMKYGxhc3Qgw5cgKDEwXzAwMCArIGJwcykgLyAxMF8wMDBgIGF0IGxlZGdlciBgbm93YC4gU2NhbGluZyB0aGUgaGlzdG9yeSBtYWtlcyBhIG1lZGlhbi1vZi01CnJlYWRlciAoUHJpY2VBZGFwdGVyKSBzZWUgdGhlIHNob2NrIGF0IG9uY2U7IGxhdGVyIHJlbGF5ZXIgcHVzaGVzIGdyYWR1YWxseSByZXBsYWNlIGl0LgpNb2NrLW9ubHkgYmVoYXZpb3VyLCBsYWJlbGxlZCBpbiB0aGUgVUkuClBvc2l0aXZlIGJwcyA9IGxvY2FsIGN1cnJlbmN5IHN0cmVuZ3RoZW5zIChVU0QgcGVyIHVuaXQgdXAgPT4gbW9yZSBVU0RDIG5lZWRlZCkuAAAABXNob2NrAAAAAAAAAgAAAAAAAAAFYXNzZXQAAAAAAAfQAAAABUFzc2V0AAAAAAAAAAAAAANicHMAAAAABQAAAAA=", "AAAAAAAAAAAAAAAGYXNzZXRzAAAAAAAAAAAAAQAAA+oAAAfQAAAABUFzc2V0AAAA", "AAAAAAAAACBOZXdlc3QgZmlyc3QsIGF0IG1vc3QgYHJlY29yZHNgLgAAAAZwcmljZXMAAAAAAAIAAAAAAAAABWFzc2V0AAAAAAAH0AAAAAVBc3NldAAAAAAAAAAAAAAHcmVjb3JkcwAAAAAEAAAAAQAAA+gAAAPqAAAH0AAAAAlQcmljZURhdGEAAAA=", "AAAAAAAAAAAAAAAIZGVjaW1hbHMAAAAAAAAAAQAAAAQ=", "AAAAAAAAAAAAAAAJbGFzdHByaWNlAAAAAAAAAQAAAAAAAAAFYXNzZXQAAAAAAAfQAAAABUFzc2V0AAAAAAAAAQAAA+gAAAfQAAAACVByaWNlRGF0YQAAAA==", "AAAAAAAAAFZUaW1lc3RhbXAgbXVzdCBiZSBuZXdlciB0aGFuIHRoZSBhc3NldCdzIGxhdGVzdCByZWNvcmQ7IHByaWNlID4gMCAoZWxzZSBJbnZhbGlkUHJpY2UpLgAAAAAACXNldF9wcmljZQAAAAAAAAMAAAAAAAAABWFzc2V0AAAAAAAH0AAAAAVBc3NldAAAAAAAAAAAAAAFcHJpY2UAAAAAAAALAAAAAAAAAAl0aW1lc3RhbXAAAAAAAAAGAAAAAA==", "AAAAAAAAAAAAAAAKcmVzb2x1dGlvbgAAAAAAAAAAAAEAAAAE", "AAAAAAAAAAAAAAAObGFzdF90aW1lc3RhbXAAAAAAAAAAAAABAAAABg==", "AAAAAgAAAAAAAAAAAAAABUFzc2V0AAAAAAAAAgAAAAEAAAAAAAAAB1N0ZWxsYXIAAAAAAQAAABMAAAABAAAAAAAAAAVPdGhlcgAAAAAAAAEAAAAR", "AAAABAAAAKBPbmUgZXJyb3IgZW51bSBmb3IgZXZlcnkgUmVudHN0YXIgY29udHJhY3Qgc28gY29kZXMgbWVhbiB0aGUgc2FtZSB0aGluZyBldmVyeXdoZXJlLgoxLi49MjAgYXJlIGV4YWN0bHkgZG9jcy8wMiDCpzUuNS4gMjErIGFyZSBhZGRpdGlvbnMgKGRvY3VtZW50ZWQgaW4gZG9jcy8wMikuAAAAAAAAAAVFcnJvcgAAAAAAABYAAAAAAAAAEkFscmVhZHlJbml0aWFsaXplZAAAAAAAAQAAAAAAAAANTm90QXV0aG9yaXplZAAAAAAAAAIAAAAAAAAADExhZGRlckJyZWFjaAAAAAMAAAAAAAAAEFByaWNlVW5hdmFpbGFibGUAAAAEAAAAAAAAAApTdGFsZVByaWNlAAAAAAAFAAAAAAAAABFBZGFwdGVyTm90QWxsb3dlZAAAAAAAAAYAAAAAAAAADUFkYXB0ZXJQYXVzZWQAAAAAAAAHAAAAAAAAAAlCcmVha2VyT24AAAAAAAAIAAAAAAAAAA1ZaWVsZERpc2FibGVkAAAAAAAACQAAAAAAAAANRXhwb3N1cmVMaW1pdAAAAAAAAAoAAAAAAAAACkJlbG93Rmxvb3IAAAAAAAsAAAAAAAAABk5vdER1ZQAAAAAADAAAAAAAAAAQQWxyZWFkeUNvbXBsZXRlZAAAAA0AAAAAAAAAFUluc3VmZmljaWVudExpcXVpZGl0eQAAAAAAAA4AAAAAAAAAElRvb01hbnlPYmxpZ2F0aW9ucwAAAAAADwAAAAAAAAARSW52YWxpZE9ibGlnYXRpb24AAAAAAAAQAAAAAAAAAAtOb3REZW1vTW9kZQAAAAARAAAAAAAAAAxNYXRoT3ZlcmZsb3cAAAASAAAAAAAAABJUaW1lT2Zmc2V0RGVjcmVhc2UAAAAAABMAAAAAAAAAD0FkYXB0ZXJOb3RFbXB0eQAAAAAUAAAAU01vY2tTZXA0ME9yYWNsZTogcHJpY2UgPD0gMCwgb3IgdGltZXN0YW1wIG5vdCBuZXdlciB0aGFuIHRoZSBhc3NldCdzIGxhdGVzdCByZWNvcmQuAAAAAAxJbnZhbGlkUHJpY2UAAAAVAAAANlRva2VuIGFtb3VudCA8PSAwIHdoZXJlIGEgcG9zaXRpdmUgYW1vdW50IGlzIHJlcXVpcmVkLgAAAAAADUludmFsaWRBbW91bnQAAAAAAAAW", "AAAAAQAAAAAAAAAAAAAACVByaWNlRGF0YQAAAAAAAAIAAAAAAAAABXByaWNlAAAAAAAACwAAAAAAAAAJdGltZXN0YW1wAAAAAAAABg=="]),
      options
    );
  }

   static deploy<T = Client>(options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options);
  }
  public readonly fromJson = {
    base : this.txFromJson<Asset>,  init : this.txFromJson<void>,  price : this.txFromJson<PriceData | null>,  shock : this.txFromJson<void>,  assets : this.txFromJson<Array<Asset>>,  prices : this.txFromJson<Array<PriceData> | null>,  decimals : this.txFromJson<number>,  lastprice : this.txFromJson<PriceData | null>,  set_price : this.txFromJson<void>,  resolution : this.txFromJson<number>,  last_timestamp : this.txFromJson<bigint>
  };

  /** @deprecated Use fromJson instead. */
  public readonly fromJSON = this.fromJson;

}