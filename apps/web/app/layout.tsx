import type { ReactNode } from "react";
import "lenis/dist/lenis.css";
import "@hackernoon/pixel-icon-library/fonts/iconfont.css";
import "../design/novo.css";
import "./landing.css";

export const metadata = {
  title: "Novo — Get paid on your terms",
  description:
    "Explore programmable USDC payment links and milestone escrow on Stellar.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="novo">{children}</body>
    </html>
  );
}
