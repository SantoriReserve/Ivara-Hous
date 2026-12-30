import type { Metadata } from "next";

export const metadata: Metadata = {
  title: {
    default: "Partner Platform",
    template: "%s | Partner Platform",
  },
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
};

export default function PartnersLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
