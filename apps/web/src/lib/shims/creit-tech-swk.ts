// Build shim (next.config.ts turbopack.resolveAlias). smart-account-kit's index re-exports
// StellarWalletsKitAdapter, whose dynamic import of "@creit-tech/stellar-wallets-kit/modules/utils"
// pulls @metamask/connect-stellar, which imports `ModuleType` from the npm name
// "@creit.tech/stellar-wallets-kit" (not installed: we use the JSR copy, same library). Rentstar
// never calls that adapter; this only lets the bundle resolve. ModuleType is the same enum.
export { ModuleType } from "@creit-tech/stellar-wallets-kit/types";
