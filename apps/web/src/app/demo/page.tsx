import { notFound } from "next/navigation";
import { Stub } from "@/components/Stub";

// Operator controls exist only in demo mode (docs/04 "/demo").
export default function Demo() {
  if (process.env.DEMO_MODE !== "true") notFound();
  return <Stub title="Demo controls">Time travel, FX shock, pool pause, APY, reset seed (Day 8).</Stub>;
}
