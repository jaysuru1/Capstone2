import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: {
    default: "TIA-DAS | Daet Tourism Impact Assessment and Data Analytics System",
    template: "%s | TIA-DAS",
  },
  description:
    "Tourism Impact Assessment and Data Analytics System of the Municipal Tourism, Culture and Arts Office of Daet, Camarines Norte — Subsystem 10 of CONNECT-DAET.ph.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0b2545",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
