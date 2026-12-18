import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const geist = localFont({ src: "../fonts/geist.woff2", variable: "--font-geist", weight: "100 900" });
const bricolage = localFont({ src: "../fonts/bricolage.woff2", variable: "--font-bricolage", weight: "200 800" });
export const metadata: Metadata = { title: { default: "Cartoon Factory", template: "%s · Cartoon Factory" }, description: "Writes, animates, voices and publishes cartoon comedy Shorts.", robots: { index: false } };
export default function RootLayout({ children }: { children: React.ReactNode }) { return <html lang="en" className={`${geist.variable} ${bricolage.variable}`}><body>{children}</body></html>; }
