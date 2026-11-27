import "./globals.css";
import { BRAND, BRAND_LINE } from "@/lib/config";
import type { ReactNode } from "react";

export const metadata = {
  title: BRAND_LINE,
  description: `${BRAND}: leads de personas que quieren mudarse a España, para empresas de reubicación.`,
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
