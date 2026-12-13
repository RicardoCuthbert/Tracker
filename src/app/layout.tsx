import type { Metadata, Viewport } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

// Self-hosted at build time; no runtime request to Google.
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", display: "swap", axes: ["SOFT", "opsz"] });

export const metadata: Metadata = {
  title: "Finance Planner — A little clarity",
  applicationName: "Finance Planner",
  description: "Track accounts and everyday spending in separate personal and shared workspaces, one month at a time.",
  // iPhone home-screen launch (Android reads app/manifest.ts).
  appleWebApp: { capable: true, title: "Finance Planner", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#e0f2fe" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${jakarta.variable} ${fraunces.variable}`}><body>{children}</body></html>;
}
