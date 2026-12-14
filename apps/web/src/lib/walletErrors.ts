// Plain-language messages for passkey (WebAuthn) and wallet errors (pure, tested). Browsers report
// WebAuthn failures as DOMException names (WebAuthn Level 2 §5.1.3 / §5.1.4: NotAllowedError when
// the user cancels or the ceremony times out, InvalidStateError when the credential already exists
// on create, SecurityError for an invalid origin / RP ID, NotSupportedError, AbortError) with a
// technical message that can carry a spec link: never shown to the user as is.

const MESSAGES = {
  NotAllowedError: "The passkey request was cancelled or timed out. Try again and confirm with your fingerprint, face or PIN.",
  AbortError: "The passkey request was cancelled. Try again.",
  InvalidStateError: "This device already has a Rentstar passkey. Use “I have a passkey” to sign in with it.",
  SecurityError: "Passkeys need a secure page: open Rentstar over https (or on localhost) and try again.",
  NotSupportedError: "This browser or device does not support passkeys. Try another browser, or use the Freighter wallet.",
} as const;

/** WebAuthn error kind from a DOMException name or, when a library re-wraps it, from its message. */
export function webAuthnKind(e: unknown): keyof typeof MESSAGES | null {
  const name = String((e as { name?: string })?.name ?? "");
  if (name in MESSAGES) return name as keyof typeof MESSAGES;
  const msg = String((e as { message?: string })?.message ?? e);
  if (/NotAllowedError|timed out or was not allowed|not allowed/i.test(msg)) return "NotAllowedError";
  if (/InvalidStateError|already registered|credential.*exists/i.test(msg)) return "InvalidStateError";
  if (/SecurityError|invalid domain|relying party|rp ?id/i.test(msg)) return "SecurityError";
  if (/NotSupportedError|not supported|PublicKeyCredential is not defined/i.test(msg)) return "NotSupportedError";
  if (/AbortError|aborted/i.test(msg)) return "AbortError";
  return null;
}

/** Drops links ("See: https://…") and stack-like tails, keeps the first sentence-ish line. */
export function cleanMessage(raw: string): string {
  const line = raw.split("\n")[0] ?? raw;
  const noLinks = line.replace(/\s*(see:?\s*)?https?:\/\/\S+/gi, "").replace(/\s{2,}/g, " ").trim();
  return noLinks.replace(/[:,;\s]+$/, "");
}

/** Message for the user: a known WebAuthn case, else the cleaned original (fallback if empty). */
export function friendlyWalletError(e: unknown, fallback = "Something went wrong with the wallet. Try again."): string {
  const kind = webAuthnKind(e);
  if (kind) return MESSAGES[kind];
  const msg = cleanMessage(String((e as { message?: string })?.message ?? e));
  return msg || fallback;
}
