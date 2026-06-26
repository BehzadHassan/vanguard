import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "VANGUARD Command Center",
  description: "Next-gen professional CCTV dashboard",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className={`${inter.variable} ${mono.variable} font-sans bg-[#050505] text-neutral-300 min-h-screen flex flex-col selection:bg-blue-500/30 overflow-hidden`}>
        {/* The entire app lives in the unified page.tsx dashboard */}
        {children}
      </body>
    </html>
  );
}
