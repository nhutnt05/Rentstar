"use client";
// Keeper / relayer liveness chips for the dashboard header (Day 10 / P3), from /api/health.
import { useApi } from "@/lib/api";

type Liveness = "live" | "late" | "error" | "down";
interface Health {
  status: Liveness;
  ageSecs: number | null;
  note: string | null;
}

const DOT: Record<Liveness, string> = {
  live: "bg-covered",
  error: "bg-risk",
  late: "bg-risk",
  down: "bg-short",
};

function age(s: number | null): string {
  if (s === null) return "never seen";
  if (s < 90) return `${s} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 172_800) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} d ago`;
}

const WORD: Record<Liveness, string> = { live: "running", error: "last pass failed", late: "late", down: "not running" };

function Chip({ name, h }: { name: string; h: Health | undefined }) {
  if (!h) return null;
  const title = `${name}: ${WORD[h.status]}, last pass ${age(h.ageSecs)}${h.note ? ` (${h.note})` : ""}`;
  return (
    <span title={title} className="inline-flex items-center gap-1.5 rounded-md bg-navy-800 px-2 py-0.5 text-xs text-slate-300">
      <span aria-hidden className={`h-2 w-2 rounded-full ${DOT[h.status]} ${h.status === "live" ? "animate-pulse motion-reduce:animate-none" : ""}`} />
      {name} <span className="text-slate-400">{h.status === "live" ? age(h.ageSecs) : WORD[h.status]}</span>
      <span className="sr-only">{title}</span>
    </span>
  );
}

export function ServiceStatus() {
  const { data } = useApi<{ keeper: Health; relayer: Health }>("/api/health", { refreshMs: 30_000 });
  if (!data) return null;
  return (
    <span className="inline-flex items-center gap-2" aria-label="Background services">
      <Chip name="Keeper" h={data.keeper} />
      <Chip name="Relayer" h={data.relayer} />
    </span>
  );
}
