import type { OracleRowJson } from "@/lib/api";
import { diffBps, formatAge, formatBps, formatDateTime, formatFx } from "@/lib/format";
import { Card } from "./Card";

const MOCK = "FX: mock mirroring Reflector mainnet";

export function FxCard({ rows, stale }: { rows: OracleRowJson[]; stale: string[] }) {
  return (
    <Card title="FX rates" aside={<span className="text-xs text-slate-400">price the vault uses vs Reflector mainnet</span>}>
      {rows.length === 0 && <p className="text-slate-400">No currencies configured.</p>}
      <ul className="space-y-4">
        {rows.map((r) => (
          <FxRow key={r.currency} r={r} stale={stale.includes(r.currency)} />
        ))}
      </ul>
    </Card>
  );
}

function FxRow({ r, stale }: { r: OracleRowJson; stale: boolean }) {
  const mock = r.source === MOCK;
  const d = r.mainnet ? diffBps(r.price, r.mainnet.price) : null;
  return (
    <li className="rounded-xl border border-navy-800 bg-navy-950/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-lg font-semibold text-white">{r.currency}</span>
        <span className="flex flex-wrap gap-2 text-xs">
          <span className={`rounded px-2 py-0.5 ${mock ? "bg-gold-500/15 text-gold-300" : "bg-navy-700 text-slate-200"}`}>
            {r.source}
          </span>
          {stale && (
            <span className="rounded bg-risk/15 px-2 py-0.5 text-amber-200">
              <span aria-hidden>⚠ </span>stale
            </span>
          )}
        </span>
      </div>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-slate-400">{mock ? "Testnet mirror (vault uses)" : "Reflector testnet (vault uses)"}</dt>
          <dd className="font-medium text-white tabular-nums">{formatFx(r.price, r.decimals, r.currency)}</dd>
          <dd className="text-xs text-slate-400" title={formatDateTime(r.timestamp)}>
            {formatDateTime(r.timestamp)} · {formatAge(r.ageSecs)}
          </dd>
        </div>
        <div>
          <dt className="text-slate-400">Reflector mainnet</dt>
          {r.mainnet ? (
            <>
              <dd className="font-medium text-white tabular-nums">{formatFx(r.mainnet.price, r.decimals, r.currency)}</dd>
              <dd className="text-xs text-slate-400">{formatDateTime(r.mainnet.timestamp)}</dd>
            </>
          ) : (
            <dd className="text-slate-400">unavailable</dd>
          )}
        </div>
      </dl>
      {d !== null && d !== 0n && (
        <p className="mt-2 text-xs text-slate-300">
          Vault price differs from mainnet by <b className="text-white">{formatBps(d)}</b>
          {mock ? " (demo shock or relay pending)" : ""}.
        </p>
      )}
      {mock && <p className="mt-2 text-xs text-slate-400">Source: Reflector mainnet → mirrored to testnet</p>}
    </li>
  );
}
