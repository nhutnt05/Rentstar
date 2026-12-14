"use client";
// Cash ladder (docs/04 §3): one column per upcoming payment at its due date, height = USDC it
// costs at today's rate, coloured AND labelled by what covers it (liquid / yield / short).
// Dashed reference line at now + H ("Reserve window"); buffer as a band. Hover/focus tooltip and a
// table view carry every number (dataviz skill: marks, interaction, accessibility).
// Paid months (Day 7, from Paid events) sit left of "Today" with a "PAID ✓" stamp linking the tx.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CoveredBy, LadderRowJson, ObligationJson, StateJson } from "@/lib/api";
import { formatDate, formatLocal, formatUsdc } from "@/lib/format";
import { PaidStamp } from "@/components/PaidStamp";
import { txUrl } from "@/components/TxLink";
import { Card } from "./Card";
import { DAY, layoutLadder, MAX_BARS, MAX_PAID } from "./ladderGeometry";

const HEIGHT = 280;

const LABEL_GAP = 44;
/** PAID stamps are 54px wide: one per cluster of side-by-side bars (the table keeps every link). */
const STAMP_GAP = 58;
function labelled<T extends { cx: number }>(bars: T[], gap = LABEL_GAP): T[] {
  const out: T[] = [];
  for (const b of bars) if (out.length === 0 || b.cx - out[out.length - 1].cx >= gap) out.push(b);
  return out;
}

export const COVERAGE: Record<CoveredBy, { label: string; short: string; icon: string; fill: string; note: string }> = {
  liquid: { label: "Liquid", short: "Liquid", icon: "✓", fill: "var(--color-ladder-liquid)", note: "paid from liquid USDC" },
  deployed: { label: "In yield", short: "Yield", icon: "↺", fill: "var(--color-ladder-yield)", note: "paid after recalling from the yield pool" },
  short: { label: "Short", short: "Short", icon: "✕", fill: "var(--color-ladder-short)", note: "not covered: deposit before the due date" },
  // Muted on purpose (done, not a risk state); identity comes from the PAID stamp + label, not the colour.
  paid: { label: "Paid", short: "Paid", icon: "✓", fill: "var(--color-navy-600)", note: "paid to the landlord" },
};

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function LadderTimeline({ s, paid = [] }: { s: StateJson; paid?: LadderRowJson[] }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const hatch = useId().replace(/:/g, "");
  const obligations = useMemo(() => new Map(s.obligations.map((o) => [o.id, o])), [s.obligations]);
  const horizonDays = Number(BigInt(s.policy.horizonSecs) / BigInt(DAY));
  const shown = useMemo(() => [...paid.slice(-MAX_PAID), ...s.ladder.slice(0, MAX_BARS)], [paid, s.ladder]);
  const upcoming = shown.filter((r) => r.coveredBy !== "paid").length;
  const g = useMemo(
    () => (width > 0 ? layoutLadder(shown, { now: s.now, horizonSecs: s.policy.horizonSecs, buffer: s.policy.buffer, width, height: HEIGHT }) : null),
    [shown, s.now, s.policy.horizonSecs, s.policy.buffer, width],
  );
  const hasBuffer = BigInt(s.policy.buffer) > 0n;
  const firstUpcoming = g?.bars.find((b) => b.row.coveredBy !== "paid");
  const used = new Set(shown.map((r) => r.coveredBy));
  const bar = active !== null ? g?.bars[active] : undefined;

  return (
    <Card
      title="Cash ladder"
      aside={
        <span className="text-xs text-slate-400">
          next {upcoming} payment{upcoming === 1 ? "" : "s"} · USDC at today&apos;s rate
        </span>
      }
    >
      {/* Legend: one row above the plot; swatch beside text, text in text ink. */}
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-300">
        {(Object.keys(COVERAGE) as CoveredBy[]).filter((k) => k !== "paid" || used.has("paid")).map((k) => (
          <li key={k} className={`flex items-center gap-1.5 ${used.has(k) ? "" : "opacity-50"}`}>
            <span className="inline-block size-3 rounded-sm" style={{ background: COVERAGE[k].fill }} aria-hidden />
            {COVERAGE[k].icon} {COVERAGE[k].label}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <svg width="16" height="10" aria-hidden>
            <line x1="8" y1="0" x2="8" y2="10" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="3 2" />
          </svg>
          Reserve window (now + {horizonDays} d)
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-4 rounded-sm bg-gold-400/20 ring-1 ring-gold-400/40" aria-hidden />
          Buffer {hasBuffer ? formatUsdc(s.policy.buffer) : "none (0 USDC)"}
        </li>
      </ul>

      <div ref={box} className="relative w-full" style={{ height: HEIGHT }}>
        {shown.length === 0 ? (
          <p className="pt-16 text-center text-slate-400">No unpaid payments scheduled.</p>
        ) : (
          g && (
            <svg
              width={g.width}
              height={g.height}
              role="img"
              aria-label={`Cash ladder: ${upcoming} upcoming payments. ${summarize(shown)}`}
              onMouseLeave={() => setActive(null)}
            >
              <defs>
                <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="6" stroke="#7f1d1d" strokeWidth="2" />
                </pattern>
              </defs>

              {/* grid + y axis (recessive hairlines) */}
              {g.yTicks.map((t) => (
                <g key={t.value}>
                  <line x1={g.plot.left} x2={g.plot.right} y1={t.y} y2={t.y} stroke="#1c2f63" strokeWidth="1" />
                  <text x={g.plot.left - 8} y={t.y} dy="0.32em" textAnchor="end" className="fill-slate-400 text-[11px] tabular-nums">
                    {t.value.toLocaleString("en-US")}
                  </text>
                </g>
              ))}
              <text x={0} y={g.plot.top - 10} textAnchor="start" className="fill-slate-400 text-[11px]">
                USDC
              </text>

              {/* buffer band: fixed USDC always kept liquid */}
              {g.bufferY !== null && (
                <g>
                  <rect
                    x={g.xNow}
                    y={g.bufferY}
                    width={g.plot.right - g.xNow}
                    height={g.plot.bottom - g.bufferY}
                    fill="var(--color-gold-400)"
                    fillOpacity="0.14"
                  />
                  <text x={g.plot.right - 4} y={g.bufferY - 4} textAnchor="end" className="fill-gold-300 text-[11px]">
                    Buffer {formatUsdc(s.policy.buffer)}
                  </text>
                </g>
              )}

              {/* today (vault clock) */}
              <line x1={g.xNow} x2={g.xNow} y1={g.plot.top - 6} y2={g.plot.bottom} stroke="#475569" strokeWidth="1" />
              <text x={g.xNow + 4} y={g.plot.top - 10} textAnchor="start" className="fill-slate-400 text-[11px]">
                Today
              </text>

              {/* bars: coverage fill (+ hatch when short), 4px rounded data end */}
              {g.bars.map((b) => (
                <g key={`${b.row.id}-${b.row.k}`} opacity={active === null || active === b.index ? 1 : 0.55}>
                  <path d={b.path} fill={COVERAGE[b.row.coveredBy].fill} />
                  {b.row.coveredBy === "short" && <path d={b.path} fill={`url(#${hatch})`} />}
                </g>
              ))}

              {/* reserve window: dashed reference line, over bars, ends in its name */}
              <line
                x1={g.xWindow}
                x2={g.xWindow}
                y1={g.plot.top - 6}
                y2={g.plot.bottom}
                stroke="#94a3b8"
                strokeWidth="1.5"
                strokeDasharray="6 4"
              />
              <text
                x={g.xWindow + 4}
                y={g.plot.top - 10}
                textAnchor={g.xWindow > g.width - 170 ? "end" : "start"}
                dx={g.xWindow > g.width - 170 ? -8 : 0}
                className="fill-slate-300 text-[11px]"
              >
                Reserve window · {horizonDays} d
              </text>

              {/* selective direct label: the next payment's amount at its bar tip */}
              {firstUpcoming && (
                <text x={firstUpcoming.cx} y={firstUpcoming.y - 6} textAnchor="middle" className="fill-white text-[11px] font-medium tabular-nums">
                  {formatUsdc(firstUpcoming.row.usdc, { unit: false })}
                </text>
              )}

              {/* x labels: date + coverage word/icon (never colour alone) */}
              {/* two obligations due days apart would print on top of each other: label only bars
                  at least LABEL_GAP px from the last labelled one (the hover tooltip and the table keep every row) */}
              {labelled(g.bars).map((b) => (
                <g key={`l-${b.row.id}-${b.row.k}`} className="text-[11px]">
                  <text x={b.cx} y={g.plot.bottom + 16} textAnchor="middle" className="fill-slate-300">
                    {formatDate(b.row.due, { year: false })}
                  </text>
                  <text x={b.cx} y={g.plot.bottom + 32} textAnchor="middle" className="fill-slate-400">
                    {COVERAGE[b.row.coveredBy].icon}
                    {g.roomyLabels ? ` ${COVERAGE[b.row.coveredBy].short}` : ""}
                  </text>
                </g>
              ))}

              {/* hit targets (bigger than the marks), keyboard focusable */}
              {g.bars.map((b) => (
                <rect
                  key={`h-${b.row.id}-${b.row.k}`}
                  x={b.cx - b.hitW / 2}
                  y={g.plot.top}
                  width={b.hitW}
                  height={g.plot.bottom - g.plot.top + 36}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={describe(b.row, obligations.get(b.row.id))}
                  onMouseEnter={() => setActive(b.index)}
                  onFocus={() => setActive(b.index)}
                  onBlur={() => setActive(null)}
                  className="cursor-default outline-none focus-visible:stroke-gold-300 focus-visible:stroke-2"
                />
              ))}
              {/* PAID stamps on top of the hit targets so they stay clickable */}
              {labelled(
                g.bars.filter((b) => b.row.coveredBy === "paid" && b.row.txHash).sort((p, q) => p.cx - q.cx),
                STAMP_GAP,
              ).map((b) => (
                  <a
                    key={`p-${b.row.id}-${b.row.k}`}
                    href={txUrl(b.row.txHash!)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Paid ${formatDate(b.row.due)}: view the payment transaction`}
                  >
                    <g transform={`translate(${b.cx},${Math.min(...g.bars.filter((o) => Math.abs(o.cx - b.cx) < STAMP_GAP).map((o) => o.y)) - 16}) rotate(-8)`}>
                      <rect x={-27} y={-9} width={54} height={18} rx={3} fill="var(--color-navy-900)" stroke="var(--color-gold-300)" strokeWidth={1.5} />
                      <text textAnchor="middle" dy="0.35em" className="fill-gold-300 text-[10px] font-bold tracking-wider">
                        PAID ✓
                      </text>
                    </g>
                  </a>
                ))}
            </svg>
          )
        )}

        {bar && g && (
          <Tooltip
            row={bar.row}
            ob={obligations.get(bar.row.id)}
            left={Math.min(Math.max(bar.cx, 110), g.width - 110)}
            top={Math.max(bar.y - 8, 0)}
          />
        )}
      </div>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-slate-400 hover:text-slate-200">Show as table</summary>
        <LadderTable rows={shown} obligations={obligations} />
      </details>
    </Card>
  );
}

function localOf(row: LadderRowJson, ob: ObligationJson | undefined): string {
  return ob ? formatLocal(row.local, ob.local_decimals, ob.currency) : row.local;
}

function describe(row: LadderRowJson, ob: ObligationJson | undefined): string {
  const c = COVERAGE[row.coveredBy];
  return `${formatDate(row.due)}: ${localOf(row, ob)} = ${formatUsdc(row.usdc)}, ${c.label} (${c.note})`;
}

function summarize(rows: LadderRowJson[]): string {
  const n = (k: CoveredBy) => rows.filter((r) => r.coveredBy === k).length;
  return `${n("paid") ? `${n("paid")} paid, ` : ""}${n("liquid")} covered by liquid, ${n("deployed")} by yield, ${n("short")} short.`;
}

function Tooltip({ row, ob, left, top }: { row: LadderRowJson; ob: ObligationJson | undefined; left: number; top: number }) {
  const c = COVERAGE[row.coveredBy];
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-10 w-56 -translate-x-1/2 -translate-y-full rounded-lg border border-navy-600 bg-navy-950 p-3 text-xs shadow-xl"
      style={{ left, top }}
    >
      <p className="font-semibold text-white">
        {formatDate(row.due)} · payment {row.k + 1}
        {ob ? ` of ${ob.count}` : ""}
      </p>
      <p className="mt-1 text-slate-300">{localOf(row, ob)}</p>
      <dl className="mt-2 space-y-0.5 text-slate-300">
        {row.coveredBy === "paid" ? (
          <>
            <Row k="Paid (USDC sent)" v={formatUsdc(row.usdc, { digits: 7 })} />
            {row.paidAt && <Row k="Paid at (vault clock)" v={formatDate(row.paidAt)} />}
          </>
        ) : (
          <>
            <Row k="Pays (today's rate)" v={formatUsdc(row.usdc, { rounding: "ceil" })} />
            {row.inHorizon && <Row k="Held in reserve" v={formatUsdc(row.reserve, { rounding: "ceil" })} />}
            <Row k="Cumulative" v={formatUsdc(row.cumulative)} />
          </>
        )}
      </dl>
      <p className="mt-2 flex items-center gap-1.5 text-slate-200">
        <span className="inline-block size-2.5 rounded-sm" style={{ background: c.fill }} aria-hidden />
        {c.icon} {c.label}: {c.note}
      </p>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt>{k}</dt>
      <dd className="text-white tabular-nums">{v}</dd>
    </div>
  );
}

function LadderTable({ rows, obligations }: { rows: LadderRowJson[]; obligations: Map<number, ObligationJson> }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full text-left text-slate-300">
        <thead className="text-xs text-slate-400">
          <tr>
            <th className="py-1 pr-3 font-normal">Due</th>
            <th className="py-1 pr-3 font-normal">Rent</th>
            <th className="py-1 pr-3 text-right font-normal">USDC</th>
            <th className="py-1 pr-3 text-right font-normal">Reserve (haircut)</th>
            <th className="py-1 pr-3 text-right font-normal">Cumulative</th>
            <th className="py-1 font-normal">Covered by</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r) => (
            <tr key={`${r.id}-${r.k}`} className="border-t border-navy-800">
              <td className="py-1 pr-3">{formatDate(r.due)}</td>
              <td className="py-1 pr-3">{localOf(r, obligations.get(r.id))}</td>
              <td className="py-1 pr-3 text-right">{formatUsdc(r.usdc, { unit: false })}</td>
              <td className="py-1 pr-3 text-right">{r.inHorizon ? formatUsdc(r.reserve, { unit: false }) : "—"}</td>
              <td className="py-1 pr-3 text-right">{r.coveredBy === "paid" ? "—" : formatUsdc(r.cumulative, { unit: false })}</td>
              <td className="py-1">
                {r.coveredBy === "paid" && r.txHash ? (
                  <PaidStamp hash={r.txHash} />
                ) : (
                  <>
                    {COVERAGE[r.coveredBy].icon} {COVERAGE[r.coveredBy].label}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
