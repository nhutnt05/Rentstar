// Liveness of the long-running processes (Day 10 / P3). The keeper and the relayer write one line
// per process into logs/heartbeat-<service>.json after every pass; the web reads it (/api/health) and the
// dashboard shows "Keeper: 2 min ago". Pure helpers here; the file write is in `beat()`.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export type Service = "keeper" | "relayer";
export const SERVICES: Service[] = ["keeper", "relayer"];

export interface Beat {
  /** End of the last pass (ISO). */
  ts: string;
  /** Loop interval of that process, seconds: a beat older than 2 intervals (+ 1 min) is late. */
  intervalSecs: number;
  /** false when the pass threw (the loop keeps running and retries next interval). */
  ok: boolean;
  note?: string;
  pid?: number;
}
export type Beats = Partial<Record<Service, Beat>>;

export type Liveness = "live" | "late" | "error" | "down";
export interface ServiceHealth {
  status: Liveness;
  /** Seconds since the last beat; null if never seen. */
  ageSecs: number | null;
  lastTs: string | null;
  note: string | null;
}

const GRACE_SECS = 60;

/**
 * live  = beat within 2 intervals (+ 1 min grace) and the pass succeeded;
 * error = recent beat, but the pass failed;
 * late  = no beat for 2..6 intervals (process hung or stopped recently);
 * down  = no beat for longer, or never.
 */
export function healthOf(b: Beat | undefined, nowMs: number): ServiceHealth {
  if (!b) return { status: "down", ageSecs: null, lastTs: null, note: null };
  const t = Date.parse(b.ts);
  if (Number.isNaN(t)) return { status: "down", ageSecs: null, lastTs: null, note: null };
  const age = Math.max(0, Math.round((nowMs - t) / 1000));
  const every = b.intervalSecs > 0 ? b.intervalSecs : 300;
  const status: Liveness =
    age <= 2 * every + GRACE_SECS ? (b.ok ? "live" : "error") : age <= 6 * every + GRACE_SECS ? "late" : "down";
  return { status, ageSecs: age, lastTs: b.ts, note: b.note ?? null };
}

/** One file per process (logs/heartbeat-keeper.json, …): no read-modify-write race between them. */
export const heartbeatFile = (root: string, service: Service) => resolve(root, `logs/heartbeat-${service}.json`);

/** Parses one service's file; null if missing or malformed. */
export function parseBeat(text: string | null): Beat | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as Partial<Beat>;
    if (typeof v.ts !== "string" || typeof v.intervalSecs !== "number" || typeof v.ok !== "boolean") return null;
    return { ts: v.ts, intervalSecs: v.intervalSecs, ok: v.ok, ...(typeof v.note === "string" ? { note: v.note } : {}) };
  } catch {
    return null;
  }
}

/** Reads every service's beat. */
export function readBeats(root: string): Beats {
  const out: Beats = {};
  for (const s of SERVICES) {
    const f = heartbeatFile(root, s);
    const b = parseBeat(existsSync(f) ? readFileSync(f, "utf8") : null);
    if (b) out[s] = b;
  }
  return out;
}

/** Records one beat. Write-then-rename so a reader never sees a half-written file. Never throws. */
export function beat(root: string, service: Service, b: Omit<Beat, "ts" | "pid">): void {
  try {
    const f = heartbeatFile(root, service);
    mkdirSync(resolve(root, "logs"), { recursive: true });
    const tmp = `${f}.tmp`;
    writeFileSync(tmp, JSON.stringify({ ts: new Date().toISOString(), pid: process.pid, ...b }, null, 2) + "\n");
    renameSync(tmp, f);
  } catch (e) {
    console.log(`heartbeat write failed: ${String((e as Error)?.message ?? e)}`);
  }
}
