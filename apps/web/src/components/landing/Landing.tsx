import Link from "next/link";
import { StarMark } from "@/components/Logo";
import { OnTheRecord } from "@/components/landing/OnTheRecord";
import { RentCalculator } from "@/components/landing/RentCalculator";
import { makeT, type Lang, type T } from "@/lib/i18n";
import { LangSync } from "@/lib/lang";

// Landing (docs/04 "/"), rendered statically per language: "/" (en), "/es", "/tr" (Day 11). The hero is a rent receipt: the one picture of what Rentstar does —
// months already paid carry the PAID stamp, the next ones are held liquid, the rest earn yield.
// Figures are an illustrative example (seed lease, 2026-12-08 CLP rate, docs/06), labelled as such.

type Status = "paid" | "held" | "yield";
const STATUSES: Status[] = ["paid", "paid", "held", "yield", "yield", "yield"];

function Receipt({ t }: { t: T }) {
  const months = t("fig.months").split("|");
  const rows = STATUSES.map((status, i) => ({ due: months[i] ?? "", status }));
  const statusText: Record<Status, string> = { paid: "", held: t("fig.held"), yield: t("fig.yield") };
  const amount = t("fig.amount");
  return (
    <figure
      aria-label={t("fig.label")}
      className="relative rounded-2xl bg-[#f7f3e8] p-6 text-navy-950 shadow-[0_30px_80px_-30px_rgba(240,199,94,0.35)] sm:p-8"
    >
      <div className="flex items-start justify-between gap-4 border-b border-dashed border-navy-950/25 pb-4">
        <div>
          <p className="font-display text-xl font-semibold">{t("fig.title")}</p>
          <p className="text-sm text-navy-950/70">{t("fig.sub")}</p>
        </div>
        <StarMark className="h-7 w-7 shrink-0 text-gold-600" />
      </div>
      <ol className="divide-y divide-navy-950/10">
        {rows.map((r, i) => (
          <li key={r.due} className="flex items-center justify-between gap-3 py-2.5">
            <span className="w-16 text-sm text-navy-950/70">{r.due}</span>
            <span className="flex-1 font-display text-lg tabular-nums">{amount}</span>
            {r.status === "paid" ? (
              <span
                className="stamp-in inline-block rounded border-2 border-[#1f7a46] px-2 text-xs leading-5 font-bold tracking-wider text-[#1f7a46]"
                style={{ animationDelay: `${300 + i * 260}ms` }}
              >
                {t("fig.paid")}
              </span>
            ) : (
              <span className={`text-xs ${r.status === "held" ? "font-semibold text-navy-900" : "text-navy-950/60"}`}>
                {statusText[r.status]}
              </span>
            )}
          </li>
        ))}
      </ol>
      <figcaption className="mt-4 border-t border-dashed border-navy-950/25 pt-4 text-sm">
        <p className="flex justify-between gap-3">
          <span>{t("fig.liquid")}</span>
          <span className="font-semibold tabular-nums">47.25 USDC</span>
        </p>
        <p className="mt-1 text-xs text-navy-950/60">{t("fig.note")}</p>
      </figcaption>
    </figure>
  );
}

export function Landing({ lang }: { lang: Lang }) {
  const t = makeT(lang);
  const promises = (["p1", "p2", "p3"] as const).map((p) => ({ title: t(`${p}.title`), body: t(`${p}.body`) }));
  const steps = (["s1", "s2", "s3", "s4"] as const).map((s) => ({ title: t(`${s}.title`), body: t(`${s}.body`) }));
  return (
    <main className="flex-1" lang={lang}>
      <LangSync lang={lang} />
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 pt-16 pb-20 lg:grid-cols-[1.1fr_0.9fr] lg:pt-24">
        <div>
          <h1 className="font-display text-5xl leading-[1.05] font-semibold tracking-tight text-white sm:text-6xl">
            {t("hero.title")}
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-300">
            {t("hero.body")}
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              href="/app?readonly&tour"
              className="rounded-full bg-gold-400 px-6 py-3 font-semibold text-navy-950 hover:bg-gold-300"
            >
              {t("hero.demo")}
            </Link>
            <Link href="/app?readonly&try" className="rounded-full border border-navy-600 px-6 py-3 text-slate-100 hover:border-gold-400">
              {t("hero.try")}
            </Link>
          </div>
          <p className="mt-4 max-w-xl text-sm text-slate-400">{t("hero.note")}</p>
        </div>
        <Receipt t={t} />
      </section>

      <section id="try" className="mx-auto max-w-6xl px-6 pb-4">
        <RentCalculator lang={lang} />
      </section>

      <OnTheRecord lang={lang} />

      <section className="mx-auto max-w-6xl px-6">
        <div className="grid gap-10 border-t border-navy-800 pt-12 sm:grid-cols-3">
          {promises.map((p) => (
            <div key={p.title}>
              <h2 className="font-display text-xl font-medium text-gold-300">{p.title}</h2>
              <p className="mt-3 leading-relaxed text-slate-300">{p.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="font-display text-3xl font-medium text-white">{t("steps.title")}</h2>
        <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.title} className="relative pl-12">
              <span className="absolute top-0 left-0 font-display text-3xl font-semibold text-gold-400/80" aria-hidden>
                {i + 1}
              </span>
              <h3 className="font-semibold text-white">{s.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-300">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-24">
        <div className="flex flex-col gap-6 rounded-2xl border border-gold-400/25 bg-gradient-to-br from-navy-900 to-navy-950 p-8 sm:flex-row sm:items-center sm:justify-between sm:p-10">
          <div className="max-w-xl">
            <h2 className="font-display text-3xl font-medium text-white">{t("cta.title")}</h2>
            <p className="mt-3 text-slate-300">{t("cta.body")}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <Link href="/app?readonly&try" className="rounded-full bg-gold-400 px-6 py-3 font-semibold text-navy-950 hover:bg-gold-300">
              {t("hero.try")}
            </Link>
            <Link href="/app?readonly" className="rounded-full border border-navy-600 px-6 py-3 text-slate-100 hover:border-gold-400">
              {t("cta.demo")}
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
