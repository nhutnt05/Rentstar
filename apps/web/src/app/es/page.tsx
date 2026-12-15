import type { Metadata } from "next";
import { Landing } from "@/components/landing/Landing";

export const metadata: Metadata = {
  title: "Rentstar — un arriendo que nunca llega tarde, en cualquier moneda",
  description: "Una bóveda en Stellar que guarda la reserva de tu arriendo en USDC, con precio en pesos o liras, asegurada en la cadena.",
};

export default function Home() {
  return <Landing lang="es" />;
}
