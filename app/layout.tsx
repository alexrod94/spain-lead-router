import "./globals.css";
import { Inter } from "next/font/google";
import { BRAND, BRAND_LINE } from "@/lib/config";
import type { ReactNode } from "react";

const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata = {
  title: BRAND_LINE,
  description: `${BRAND}: leads de personas que quieren mudarse a España, para empresas de reubicación.`,
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
