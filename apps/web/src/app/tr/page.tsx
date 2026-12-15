import type { Metadata } from "next";
import { Landing } from "@/components/landing/Landing";

export const metadata: Metadata = {
  title: "Rentstar — hiçbir zaman gecikmeyen kira, her para biriminde",
  description: "Kira rezervinizi USDC olarak tutan, lira veya peso ile fiyatlanan ve zincirde güvence altına alınan bir Stellar kasası.",
};

export default function Home() {
  return <Landing lang="tr" />;
}
