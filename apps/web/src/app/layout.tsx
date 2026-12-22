import type { Metadata, Viewport } from "next";
import { Azeret_Mono, Schibsted_Grotesk } from "next/font/google";

import { Boot } from "@/components/boot";

import "./globals.css";

// Brand type: Schibsted Grotesk for UI and headlines, Azeret Mono for numerals.
// Audiowide appears only inside the logo artwork.
const schibsted = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-schibsted", display: "swap" });
const azeret = Azeret_Mono({ subsets: ["latin"], variable: "--font-azeret", display: "swap", weight: ["400", "500", "600"] });

const description =
  "Liquidation-free perpetual options for Stellar RWAs. 100% physically backed, zero margin, zero oracle settlement risk.";

export const metadata: Metadata = {
  // On Vercel the production host is known without configuration.
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000"),
  ),
  title: { default: "Flint Protocol: Perpetual RWA Options. Zero Liquidations.", template: "%s · Flint Protocol" },
  description,
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: "/apple-touch-icon-180x180.png",
  },
  openGraph: { title: "Flint Protocol", description, images: ["/og-image.png"], type: "website" },
  twitter: { card: "summary_large_image", title: "Flint Protocol", description, images: ["/og-image.png"] },
};

export const viewport: Viewport = { themeColor: "#312E81", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${schibsted.variable} ${azeret.variable}`}>
      <head><Boot /></head>
      <body>{children}</body>
    </html>
  );
}
