"use client";
import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

/** True when the URL has ?readonly: preview /app pages without a wallet (judges without Freighter). */
export function useReadOnlyParam(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => new URLSearchParams(window.location.search).has("readonly"),
    () => false,
  );
}

/** A query-string value (null when absent), e.g. ?amount= from the "Deposit X USDC" banner. */
export function useUrlParam(name: string): string | null {
  return useSyncExternalStore(
    noSubscribe,
    () => new URLSearchParams(window.location.search).get(name),
    () => null,
  );
}
