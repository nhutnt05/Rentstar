import Link from "next/link";
import { Logo } from "./Logo";
import { WalletBanner, WalletButton } from "./WalletButton";

const nav = [
  { href: "/app", label: "Dashboard" },
  { href: "/app/obligations", label: "Obligations" },
  { href: "/app/deposit", label: "Deposit" },
];

export function Header() {
  return (
    <header className="border-b border-navy-800 bg-navy-900/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-3">
        <Link href="/" aria-label="Rentstar home">
          <Logo />
        </Link>
        <nav className="hidden gap-5 text-sm text-slate-300 sm:flex">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className="hover:text-gold-300">
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          <span className="rounded-md bg-gold-500/15 px-2 py-0.5 text-xs font-semibold tracking-wide text-gold-300">TESTNET</span>
          <WalletButton />
        </div>
      </div>
      <WalletBanner />
    </header>
  );
}
