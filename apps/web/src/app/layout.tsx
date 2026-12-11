import type { Metadata } from "next";
import { Atkinson_Hyperlegible, Bricolage_Grotesque } from "next/font/google";
import { connection } from "next/server";
import { SignOutCleanup } from "@/components/SignOutCleanup";
import { SiteFooter } from "@/components/SiteFooter";
import { siteUrl } from "@/lib/site";
import "./globals.css";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
const body = Atkinson_Hyperlegible({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-atkinson", display: "swap" });

const DESCRIPTION = "Diseña patrones de colorwork y amigurumi, y sigue tu avance mientras tejes.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "LoopitaLab", template: "%s · LoopitaLab" },
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "LoopitaLab", title: "LoopitaLab", description: DESCRIPTION, locale: "es_CL", url: "/" },
  twitter: { card: "summary", title: "LoopitaLab", description: DESCRIPTION },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Todas las páginas se renderizan por solicitud: la CSP de `proxy.ts` trae un nonce nuevo cada vez y Next lo pone
  // en sus scripts. Una página prerenderizada llevaría scripts sin nonce, que el navegador bloquearía.
  await connection();
  return (
    <html lang="es-CL" className={`${display.variable} ${body.variable}`}>
      <body className="flex min-h-dvh flex-col antialiased">
        <SignOutCleanup />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
