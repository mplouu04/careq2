import type { Metadata, Viewport } from "next";
import { DM_Sans, JetBrains_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { CAREQ_PRIMARY } from "@/lib/design-tokens";
import "./globals.css";

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export const viewport: Viewport = { themeColor: CAREQ_PRIMARY };

export const metadata: Metadata = {
  title: "CAREQ: Patient Queue Management",
  description: "Digital queue management for clinics",
  manifest: "/manifest.json",
  icons: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
  other: { "text-scale": "scale" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${dmSans.variable} ${jetbrainsMono.variable} font-sans antialiased min-h-screen bg-background text-foreground`}
      >
        {children}
        <Toaster richColors position="top-center" />
      </body>
    </html>
  );
}
