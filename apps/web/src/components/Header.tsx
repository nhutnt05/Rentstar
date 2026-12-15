import Link from "next/link";
import { Logo } from "./Logo";
import { WalletBanner, WalletButton } from "./WalletButton";
import { LangSwitcher, NavLabel } from "./i18n/LangSwitcher";

const nav = [
  { href: "/app", label: "nav.dashboard" },
  { href: "/app/obligations", label: "nav.obligations" },
  { href: "/app/deposit", label: "nav.deposit" },
  { href: "/verify", label: "nav.verify" },
] as const;

export function Header() {
  return (
    <header className="relative z-30 border-b border-navy-800 bg-navy-900/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-6 py-3">
        <Link href="/" aria-label="Rentstar home">
          <Logo />
        </Link>
        <nav className="order-last flex w-full justify-center gap-5 text-sm text-slate-300 sm:order-none sm:w-auto">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className="hover:text-gold-300">
              <NavLabel k={n.label} />
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          <LangSwitcher />
          <span className="rounded-full border border-gold-500/30 px-2.5 py-0.5 text-xs font-medium text-gold-300">
            <NavLabel k="nav.testnet" />
          </span>
          <WalletButton />
        </div>
      </div>
      <WalletBanner />
    </header>
  );
}
