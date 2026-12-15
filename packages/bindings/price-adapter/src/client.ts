
import {PriceInfo} from './types.js';
import {Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address} from '@stellar/stellar-sdk';

export interface Client {
  /**
   * Once. `source` is any SEP-40 contract.
   */
  init(args: { admin: string | Address; source: string | Address; max_age_secs: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Panics StalePrice if `now - timestamp > max_age`. Extends the instance TTL: the vault's
   * keeper paths call this every day, while admin writes (the only other bump) are rare.
   */
  price(args: { currency: string }, options?: MethodOptions): Promise<AssembledTransaction<PriceInfo>>;
  set_source(args: { source: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  set_max_age(args: { secs: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Same as `price` without the staleness check (for display).
   */
  price_unchecked(args: { currency: string }, options?: MethodOptions): Promise<AssembledTransaction<PriceInfo>>;
  /**
   * Per-currency override (e.g. real Reflector testnet); None = default source.
   */
  set_currency_source(args: { currency: string; source: string | Address | null }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAAAAAAACZPbmNlLiBgc291cmNlYCBpcyBhbnkgU0VQLTQwIGNvbnRyYWN0LgAAAAAABGluaXQAAAADAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAABnNvdXJjZQAAAAAAEwAAAAAAAAAMbWF4X2FnZV9zZWNzAAAABgAAAAA=", "AAAAAAAAAKxQYW5pY3MgU3RhbGVQcmljZSBpZiBgbm93IC0gdGltZXN0YW1wID4gbWF4X2FnZWAuIEV4dGVuZHMgdGhlIGluc3RhbmNlIFRUTDogdGhlIHZhdWx0J3MKa2VlcGVyIHBhdGhzIGNhbGwgdGhpcyBldmVyeSBkYXksIHdoaWxlIGFkbWluIHdyaXRlcyAodGhlIG9ubHkgb3RoZXIgYnVtcCkgYXJlIHJhcmUuAAAABXByaWNlAAAAAAAAAQAAAAAAAAAIY3VycmVuY3kAAAARAAAAAQAAB9AAAAAJUHJpY2VJbmZvAAAA", "AAAAAAAAAAAAAAAKc2V0X3NvdXJjZQAAAAAAAQAAAAAAAAAGc291cmNlAAAAAAATAAAAAA==", "AAAAAAAAAAAAAAALc2V0X21heF9hZ2UAAAAAAQAAAAAAAAAEc2VjcwAAAAYAAAAA", "AAAAAAAAADpTYW1lIGFzIGBwcmljZWAgd2l0aG91dCB0aGUgc3RhbGVuZXNzIGNoZWNrIChmb3IgZGlzcGxheSkuAAAAAAAPcHJpY2VfdW5jaGVja2VkAAAAAAEAAAAAAAAACGN1cnJlbmN5AAAAEQAAAAEAAAfQAAAACVByaWNlSW5mbwAAAA==", "AAAAAAAAAEtQZXItY3VycmVuY3kgb3ZlcnJpZGUgKGUuZy4gcmVhbCBSZWZsZWN0b3IgdGVzdG5ldCk7IE5vbmUgPSBkZWZhdWx0IHNvdXJjZS4AAAAAE3NldF9jdXJyZW5jeV9zb3VyY2UAAAAAAgAAAAAAAAAIY3VycmVuY3kAAAARAAAAAAAAAAZzb3VyY2UAAAAAA+gAAAATAAAAAA==", "AAAABAAAAKBPbmUgZXJyb3IgZW51bSBmb3IgZXZlcnkgUmVudHN0YXIgY29udHJhY3Qgc28gY29kZXMgbWVhbiB0aGUgc2FtZSB0aGluZyBldmVyeXdoZXJlLgoxLi49MjAgYXJlIGV4YWN0bHkgZG9jcy8wMiDCpzUuNS4gMjErIGFyZSBhZGRpdGlvbnMgKGRvY3VtZW50ZWQgaW4gZG9jcy8wMikuAAAAAAAAAAVFcnJvcgAAAAAAABYAAAAAAAAAEkFscmVhZHlJbml0aWFsaXplZAAAAAAAAQAAAAAAAAANTm90QXV0aG9yaXplZAAAAAAAAAIAAAAAAAAADExhZGRlckJyZWFjaAAAAAMAAAAAAAAAEFByaWNlVW5hdmFpbGFibGUAAAAEAAAAAAAAAApTdGFsZVByaWNlAAAAAAAFAAAAAAAAABFBZGFwdGVyTm90QWxsb3dlZAAAAAAAAAYAAAAAAAAADUFkYXB0ZXJQYXVzZWQAAAAAAAAHAAAAAAAAAAlCcmVha2VyT24AAAAAAAAIAAAAAAAAAA1ZaWVsZERpc2FibGVkAAAAAAAACQAAAAAAAAANRXhwb3N1cmVMaW1pdAAAAAAAAAoAAAAAAAAACkJlbG93Rmxvb3IAAAAAAAsAAAAAAAAABk5vdER1ZQAAAAAADAAAAAAAAAAQQWxyZWFkeUNvbXBsZXRlZAAAAA0AAAAAAAAAFUluc3VmZmljaWVudExpcXVpZGl0eQAAAAAAAA4AAAAAAAAAElRvb01hbnlPYmxpZ2F0aW9ucwAAAAAADwAAAAAAAAARSW52YWxpZE9ibGlnYXRpb24AAAAAAAAQAAAAAAAAAAtOb3REZW1vTW9kZQAAAAARAAAAAAAAAAxNYXRoT3ZlcmZsb3cAAAASAAAAAAAAABJUaW1lT2Zmc2V0RGVjcmVhc2UAAAAAABMAAAAAAAAAD0FkYXB0ZXJOb3RFbXB0eQAAAAAUAAAAU01vY2tTZXA0ME9yYWNsZTogcHJpY2UgPD0gMCwgb3IgdGltZXN0YW1wIG5vdCBuZXdlciB0aGFuIHRoZSBhc3NldCdzIGxhdGVzdCByZWNvcmQuAAAAAAxJbnZhbGlkUHJpY2UAAAAVAAAANlRva2VuIGFtb3VudCA8PSAwIHdoZXJlIGEgcG9zaXRpdmUgYW1vdW50IGlzIHJlcXVpcmVkLgAAAAAADUludmFsaWRBbW91bnQAAAAAAAAW", "AAAAAQAAACZSb2J1c3QgcHJpY2UgcmV0dXJuZWQgYnkgUHJpY2VBZGFwdGVyLgAAAAAAAAAAAAlQcmljZUluZm8AAAAAAAADAAAAAAAAAAhkZWNpbWFscwAAAAQAAAAAAAAABXByaWNlAAAAAAAACwAAAAAAAAAJdGltZXN0YW1wAAAAAAAABg=="]),
      options
    );
  }

   static deploy<T = Client>(options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options);
  }
  public readonly fromJson = {
    init : this.txFromJson<void>,  price : this.txFromJson<PriceInfo>,  set_source : this.txFromJson<void>,  set_max_age : this.txFromJson<void>,  price_unchecked : this.txFromJson<PriceInfo>,  set_currency_source : this.txFromJson<void>
  };

  /** @deprecated Use fromJson instead. */
  public readonly fromJSON = this.fromJson;

}