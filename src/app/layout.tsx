import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const inter = localFont({
  src: "./fonts/inter-latin.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
});
const bricolage = localFont({
  src: "./fonts/bricolage-grotesque-latin.woff2",
  variable: "--font-bricolage",
  weight: "200 800",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Placely | Placement Portal",
  description: "Manage your placement journey with ease.",
  applicationName: "Placely",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Placely",
  },
  icons: {
    icon: "/icons/icon-192x192.png",
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

import { Toaster } from "sonner";
import { ThemeSync } from "@/shared/components/theme-sync";
import { PwaRegister } from "@/shared/components/pwa-register";
import { PwaInstallPrompt } from "@/shared/components/pwa-install-prompt";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${bricolage.variable}`} suppressHydrationWarning>
      <body className="font-sans antialiased" suppressHydrationWarning>
        <ThemeSync />
        <PwaRegister />
        <PwaInstallPrompt />
        {children}
        <Toaster position="top-right" richColors closeButton />
      </body>
    </html>
  );
}

