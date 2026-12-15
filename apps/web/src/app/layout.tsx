import type { Metadata } from "next";
import { Figtree, Fraunces, Geist_Mono } from "next/font/google";
import { Header } from "@/components/Header";
import { LangProvider } from "@/lib/lang";
import { WalletProvider } from "@/lib/wallet";
import "./globals.css";

// Fraunces (soft, warm serif) for headings and the receipt; Figtree for UI text; Geist Mono only
// for addresses and transaction hashes.
const display = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["opsz", "SOFT"] });
const sans = Figtree({ variable: "--font-figtree", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Rentstar — rent that is never late, in any currency",
  description: "A Stellar vault that holds your rent reserve in USDC, priced in pesos or lira, enforced on-chain.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <LangProvider>
          <WalletProvider>
            <Header />
            {children}
          </WalletProvider>
        </LangProvider>
      </body>
    </html>
  );
}
