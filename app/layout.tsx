import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Same four families the design system names (Instrument Serif, Plus Jakarta Sans,
// Inter, JetBrains Mono), self-hosted so the build never depends on Google Fonts
// being reachable and there is no layout shift on first paint.
const instrumentSerif = localFont({
  src: "./fonts/instrument-serif.woff2",
  weight: "400",
  variable: "--font-serif",
  display: "swap",
});

const plusJakarta = localFont({
  src: "./fonts/plus-jakarta-sans.woff2",
  weight: "200 800",
  variable: "--font-heading",
  display: "swap",
});

const inter = localFont({
  src: "./fonts/inter.woff2",
  weight: "100 900",
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono.woff2",
  weight: "100 800",
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PrepPath — Resume Defence & Interview Practice",
  description:
    "PrepPath takes you from a raw resume to interview readiness: extracted claims, a 0-100 resume score, line-by-line corrections, and a mock interview that defends every line.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${instrumentSerif.variable} ${plusJakarta.variable} ${inter.variable} ${jetbrainsMono.variable}`}
    >
      <body className="bg-background text-foreground font-sans antialiased">{children}</body>
    </html>
  );
}
