import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { AppShell } from "@/components/layout/AppShell";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "MarketPulse India — NSE/BSE Market Intelligence",
  description:
    "Editorial Indian market intelligence: Nifty 500 heatmap, market breadth, movers, screener, ETFs, MTF leverage book, and Nifty 50 backtester.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const ANTI_FOUC_SCRIPT = `
(function() {
  try {
    var raw = localStorage.getItem('mp-preferences');
    if (raw) {
      var parsed = JSON.parse(raw);
      var st = parsed && parsed.state ? parsed.state : parsed;
      if (st && st.theme) document.documentElement.dataset.theme = st.theme;
      if (st && st.palette) document.documentElement.dataset.palette = st.palette;
    } else {
      document.documentElement.dataset.theme = 'paper';
      document.documentElement.dataset.palette = 'green-red';
    }
  } catch (e) {
    document.documentElement.dataset.theme = 'paper';
    document.documentElement.dataset.palette = 'green-red';
  }
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-theme="paper"
      data-palette="green-red"
      className={`${inter.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: ANTI_FOUC_SCRIPT }} />
      </head>
      <body className="bg-bg text-ink antialiased">
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
