// Shortfall alerts (Day 11 feature 3): when a vault is still short after the keeper's rebalance, the
// tenant gets a Telegram message with the exact top-up. Numbers come from the contract views
// (liquid, required_reserve) and integer math here; no LLM. Off unless TELEGRAM_BOT_TOKEN and
// TELEGRAM_CHAT_ID are set.
//
// Telegram Bot API (https://core.telegram.org/bots/api, fetched 2026-12-15): "All queries to the
// Telegram Bot API must be served over HTTPS and need to be presented in this form:
// https://api.telegram.org/bot<token>/METHOD_NAME"; parameters may be passed as "application/json";
// the response "always has a Boolean field 'ok' and may have an optional String field 'description'".
// sendMessage: chat_id (Integer or String), text ("1-4096 characters after entities parsing").

export const ALERT_REPEAT_SECS_DEFAULT = 86_400;
const TELEGRAM_TEXT_MAX = 4096;
const USDC_UNIT = 10_000_000n;
const CENT = USDC_UNIT / 100n;

/** Per-vault alert memory, persisted by the keeper (logs/alerts.json). */
export type AlertState = Record<string, { short: boolean; lastMs: number }>;

/**
 * Alert when a vault becomes short, and again every `repeatSecs` while it stays short. A vault that
 * is covered again is reset, so the next shortfall alerts at once.
 */
export function alertDecision(
  prev: AlertState,
  vault: string,
  short: boolean,
  nowMs: number,
  repeatSecs = ALERT_REPEAT_SECS_DEFAULT,
): { send: boolean; next: AlertState } {
  const was = prev[vault];
  if (!short) {
    if (!was?.short) return { send: false, next: prev };
    return { send: false, next: { ...prev, [vault]: { short: false, lastMs: was.lastMs } } };
  }
  const due = !was?.short || nowMs - was.lastMs >= repeatSecs * 1000;
  return due ? { send: true, next: { ...prev, [vault]: { short: true, lastMs: nowMs } } } : { send: false, next: prev };
}

/** Stroops rounded UP to a whole cent: the tenant who sends this amount is never short. */
export function topUpCents(shortfall: bigint): bigint {
  if (shortfall <= 0n) return 0n;
  return ((shortfall + CENT - 1n) / CENT) * CENT;
}

const usdc2 = (v: bigint) => `${v / USDC_UNIT}.${((v % USDC_UNIT) / CENT).toString().padStart(2, "0")}`;
const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;

export function alertText(o: { vault: string; liquid: bigint; required: bigint; nextDueSecs: bigint | null; appUrl?: string }): string {
  const gap = o.required - o.liquid;
  const due =
    o.nextDueSecs !== null
      ? new Date(Number(o.nextDueSecs) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
      : null;
  const lines = [
    `Rentstar (testnet): your rent reserve is short on vault ${short(o.vault)}.`,
    `Deposit at least ${usdc2(topUpCents(gap))} USDC to cover every rent in the vault's window.`,
    ...(due ? [`Next rent due: ${due}.`] : []),
    ...(o.appUrl ? [`${o.appUrl.replace(/\/$/, "")}/app/deposit?vault=${o.vault}`] : []),
  ];
  return lines.join("\n").slice(0, TELEGRAM_TEXT_MAX);
}

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ json(): Promise<unknown> }>;

/** sendMessage; throws with Telegram's `description` when `ok` is false. Never logs the token. */
export async function sendTelegram(token: string, chatId: string, text: string, f: Fetch = fetch as unknown as Fetch): Promise<void> {
  const r = await f(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  const j = (await r.json()) as { ok?: boolean; description?: string };
  if (j.ok !== true) throw new Error(`telegram: ${j.description ?? "request failed"}`);
}
