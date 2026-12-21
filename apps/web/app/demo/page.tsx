import type { Metadata } from "next";
import { MobileDemoClient } from "./demo-client";

export const metadata: Metadata = {
  title: "Novo — Interactive Mobile Demo",
  description:
    "Explore Pay-to-Unlock delivery, instant USDC splits, and milestone-protected escrow in a mobile-first sandbox with no wallet required.",
};

export default function DemoPage() {
  return <MobileDemoClient />;
}
