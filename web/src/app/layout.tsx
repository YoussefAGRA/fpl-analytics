import type { Metadata, Viewport } from "next";
import { Mona_Sans } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { MotionProvider } from "@/components/motion-provider";
import { BottomTabs } from "@/components/shell/nav";
import { TopBar } from "@/components/shell/top-bar";
import { ENTRY_ID, ENTRY_KEY } from "@/lib/entry-id";
import "./globals.css";

const mona = Mona_Sans({ variable: "--font-mona", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  metadataBase: new URL("https://fpl-analytics-web.vercel.app"),
  title: { default: "FPL Edge", template: "%s | FPL Edge" },
  description: "Fantasy Premier League projections, captaincy, transfers and matchups from shot-level data.",
  applicationName: "FPL Edge",
  appleWebApp: { capable: true, title: "FPL Edge", statusBarStyle: "black-translucent" },
  // links shared in a chat: each page's own title and description, with the week's card (opengraph-image.tsx)
  openGraph: { type: "website", siteName: "FPL Edge", locale: "en_GB" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// A cold launch at the manifest start URL should never paint the ID form for a saved
// team. The document head runs once, so in-app Home links still open the landing page.
const resumeLive = `
  if (location.pathname === "/" && !location.hash) {
    try {
      if (${ENTRY_ID}.test(localStorage.getItem(${JSON.stringify(ENTRY_KEY)}) || "")) {
        location.replace("/live");
      }
    } catch {}
  }
`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${mona.variable} antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: resumeLive }} />
      </head>
      <body>
        <MotionProvider>
          <TopBar />
          <main>{children}</main>
          <footer className="mx-auto max-w-[87rem] px-5 pt-2 pb-[calc(var(--tab-h)+env(safe-area-inset-bottom)+1.5rem)] text-sm text-chalk-3 lg:px-10 lg:pb-12">
            <p>Projections from shot-level data. Not affiliated with the Premier League.</p>
          </footer>
          <BottomTabs />
        </MotionProvider>
        <Analytics />
      </body>
    </html>
  );
}
