// Which vault the app shows: `?vault=C…` in the page URL, kept for the tab in sessionStorage so the
// other pages (obligations, deposit) stay on it; none = the API default (deployments vault).
// Used for the Türkiye-mode vault (docs/04 §/app, Day 9 / P3).
const KEY = "rentstar.vault";
const isContract = (v: string | null): v is string => v !== null && /^C[A-Z2-7]{55}$/.test(v);

/** Adds `vault=` to an /api URL unless it already has one (pure, tested). */
export function withVault(url: string, vault: string | null): string {
  if (!vault || !url.startsWith("/api/") || /[?&]vault=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}vault=${encodeURIComponent(vault)}`;
}

/** Selected vault in the browser, or null (server default). */
export function currentVault(): string | null {
  if (typeof window === "undefined") return null;
  const p = new URLSearchParams(window.location.search).get("vault");
  if (isContract(p)) {
    sessionStorage.setItem(KEY, p);
    return p;
  }
  const s = sessionStorage.getItem(KEY);
  return isContract(s) ? s : null;
}

/** Switch the app to `vault` (full reload so every panel refetches). */
export function switchVault(vault: string): void {
  sessionStorage.setItem(KEY, vault);
  const u = new URL(window.location.href);
  u.searchParams.set("vault", vault);
  window.location.assign(u.toString());
}
