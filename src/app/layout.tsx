import type { Metadata } from "next";
import localFont from "next/font/local";
import { RecoveryLinkHandler } from "@/components/auth/RecoveryLinkHandler";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/constants";
import { isPartnerPublicPageEnabled } from "@/lib/partner/partner-config";
import "./globals.css";

const cormorant = localFont({
  src: "../fonts/cormorant-garamond-latin.woff2",
  variable: "--font-serif",
  weight: "300 600",
  display: "swap",
});

const sourceSans = localFont({
  src: "../fonts/source-sans-3-latin.woff2",
  variable: "--font-sans",
  weight: "300 600",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: `${SITE_NAME} | ${SITE_TAGLINE}`,
    template: `%s | ${SITE_NAME}`,
  },
  description:
    "Ivara Hous is a luxury travel agency connecting creators, luxury properties, travelers, and creative partners through curated partnerships and premium experiences.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${cormorant.variable} ${sourceSans.variable}`}>
      <body className="flex min-h-screen flex-col">
        <RecoveryLinkHandler />
        <Header showPartnerProgram={isPartnerPublicPageEnabled()} />
        <main className="flex-1 overflow-x-hidden">{children}</main>
        <Footer showPartnerProgram={isPartnerPublicPageEnabled()} />
      </body>
    </html>
  );
}
