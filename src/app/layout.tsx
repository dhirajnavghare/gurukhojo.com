import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { RoleProvider } from "@/lib/role-context";
import { AppShell } from "@/components/AppShell";
import { StorageNotice } from "@/components/StorageNotice";
import { isProductionEnv } from "@/lib/env";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://gurukhojo.com";
const allowIndexing = isProductionEnv();

export const viewport: Viewport = {
  themeColor: "#b84400",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "GuruKhojo — Local Tutor Discovery Platform",
    template: "%s | GuruKhojo",
  },
  description:
    "Discover platform-reviewed local tutors across subjects, boards, and areas in Nagpur and Amravati, India. Browse anonymously without an account and verify requests via one-time code.",
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: "GuruKhojo",
    title: "GuruKhojo — Local Tutor Discovery Platform",
    description:
      "Browse local tutors by subject, board, class, and area. No account needed to search.",
    images: [{ url: "/logo.png", width: 512, height: 360, alt: "GuruKhojo" }],
  },
  twitter: {
    card: "summary",
    title: "GuruKhojo — Local Tutor Discovery Platform",
    description:
      "Discover local tutors across subjects, boards, and areas in India. Browse with zero login required.",
    images: ["/logo.png"],
  },
  robots: {
    index: allowIndexing,
    follow: allowIndexing,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-IN" className={inter.variable}>
      <body className="font-sans antialiased">
        <RoleProvider>
          <AppShell>{children}</AppShell>
          <StorageNotice />
        </RoleProvider>
      </body>
    </html>
  );
}
