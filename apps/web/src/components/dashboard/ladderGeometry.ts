// Pure layout for LadderTimeline: maps ladder rows (bigint strings) to pixels. Numbers here are
// screen geometry only; every amount shown as text is formatted from the original bigint.
import type { LadderRowJson } from "@/lib/api";

export const DAY = 86_400;
export const MAX_BARS = 12; // docs/04: next 6–12 occurrences
export const MAX_PAID = 3; // most recent paid months shown with a PAID stamp
export const MAX_ROWS = MAX_BARS + MAX_PAID;
const BAR_MAX = 24; // dataviz mark spec: bars <= 24px
const RADIUS = 4;
/** Payments due this close together share one slot on the time axis (side by side). */
export const CLUSTER_SECS = 5 * DAY;

export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export const MARGINS: Margins = { top: 36, right: 16, bottom: 52, left: 48 };

export interface BarGeom {
  row: LadderRowJson;
  index: number;
  cx: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Width of the hover/focus target centred on cx (wider than the bar). */
  hitW: number;
  path: string;
}

export interface LadderGeom {
  width: number;
  height: number;
  plot: { left: number; right: number; top: number; bottom: number };
  bars: BarGeom[];
  yTicks: { value: number; y: number }[];
  xNow: number;
  xWindow: number;
  /** Buffer band top (y), or null when the buffer is 0. */
  bufferY: number | null;
  /** Bars far enough apart for the full status word under each bar; else the icon only. */
  roomyLabels: boolean;
}

const usdc = (stroops: string | bigint): number => Number(BigInt(stroops)) / 1e7;

/** Clean tick step so that max fits in <= 4 steps: 1, 2, 5 × 10^n. */
export function niceStep(max: number): number {
  if (!(max > 0)) return 1;
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * mag >= raw) return m * mag;
  return 10 * mag;
}

/** Column with a 4px rounded data end and a square baseline. */
export function barPath(x: number, y: number, w: number, base: number): string {
  const h = base - y;
  if (h <= 0) return "";
  const r = Math.min(RADIUS, w / 2, h);
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}

export function layoutLadder(
  allRows: LadderRowJson[],
  o: { now: string; horizonSecs: string; buffer: string; width: number; height: number; margins?: Margins },
): LadderGeom {
  const m = o.margins ?? MARGINS;
  const rows = allRows.slice(0, MAX_ROWS);
  const now = Number(o.now);
  const windowEnd = now + Number(o.horizonSecs);
  const dues = rows.map((r) => Number(r.due));
  const tMin = Math.min(now, ...dues) - 4 * DAY;
  const tMax = Math.max(windowEnd, ...dues) + 8 * DAY;
  const plot = { left: m.left, right: o.width - m.right, top: m.top, bottom: o.height - m.bottom };
  const x = (t: number) => plot.left + ((t - tMin) / (tMax - tMin)) * (plot.right - plot.left);

  const buffer = usdc(o.buffer);
  const step = niceStep(Math.max(buffer, ...rows.map((r) => usdc(r.usdc)), 0));
  const top = Math.max(step, Math.ceil(Math.max(buffer, ...rows.map((r) => usdc(r.usdc)), 0) / step) * step);
  const y = (v: number) => plot.bottom - (v / top) * (plot.bottom - plot.top);
  const yTicks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => ({ value: i * step, y: y(i * step) }));

  // Payments due within CLUSTER_SECS of each other (same day, or two leases a day apart) form one
  // cluster: they sit side by side around the cluster's centre, 2px surface gap between them.
  // Spacing is measured between clusters, so a 1-day gap no longer squeezes every bar to 4px.
  const distinct = [...new Set(dues)].sort((a, b) => a - b);
  const clusters: number[][] = [];
  for (const d of distinct) {
    const last = clusters[clusters.length - 1];
    if (last && d - last[0]! <= CLUSTER_SECS) last.push(d);
    else clusters.push([d]);
  }
  const clusterOf = new Map<number, number>();
  clusters.forEach((c, i) => c.forEach((d) => clusterOf.set(d, i)));
  const centers = clusters.map((c) => x((c[0]! + c[c.length - 1]!) / 2));
  const spacing = centers.length > 1 ? Math.min(...centers.slice(1).map((v, i) => v - centers[i]!)) : plot.right - plot.left;
  const sizes = clusters.map((_, i) => dues.filter((d) => clusterOf.get(d) === i).length);
  const maxGroup = Math.max(1, ...sizes);
  const w = Math.max(4, Math.min(BAR_MAX, (spacing * 0.6 - (maxGroup - 1) * 2) / maxGroup));

  // Within a cluster: earlier due first, then row order.
  const order = rows.map((r, i) => i).sort((a, b) => dues[a]! - dues[b]! || a - b);
  const slot = new Map<number, number>();
  const seen = new Map<number, number>();
  for (const i of order) {
    const c = clusterOf.get(dues[i]!)!;
    const j = seen.get(c) ?? 0;
    seen.set(c, j + 1);
    slot.set(i, j);
  }
  const bars = rows.map((row, index): BarGeom => {
    const c = clusterOf.get(dues[index]!)!;
    const n = sizes[c]!;
    const cx = centers[c]! + (slot.get(index)! - (n - 1) / 2) * (w + 2);
    const yTop = y(usdc(row.usdc));
    const bx = cx - w / 2;
    return {
      row, index, cx, x: bx, y: yTop, w, h: plot.bottom - yTop,
      hitW: Math.max(w + 4, Math.min(spacing / n, 64)),
      path: barPath(bx, yTop, w, plot.bottom),
    };
  });

  return {
    width: o.width,
    height: o.height,
    plot,
    bars,
    yTicks,
    xNow: x(now),
    xWindow: x(windowEnd),
    bufferY: buffer > 0 ? y(buffer) : null,
    roomyLabels: spacing >= 64,
  };
}
