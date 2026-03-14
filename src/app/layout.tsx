import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TradePulse AI | Advanced Forex Trading Panel",
  description: "AI-powered trading signal dashboard with Smart Money Concepts, multi-timeframe confluence, and 7-layer signal scoring for XAUUSD, Crude Oil, and CFDs.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
