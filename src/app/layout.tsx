import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ministry Tracker",
  description: "Attendance and meeting reports for The Airport City Church.",
  robots: { index: false },
  appleWebApp: { capable: true, title: "Ministry", statusBarStyle: "default" },
  icons: { icon: "/icon-192.png", apple: "/apple-icon.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f5f5f5" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={GeistSans.variable}><body>{children}</body></html>;
}
