import type { Metadata, Viewport } from "next";
import { Archivo, Big_Shoulders } from "next/font/google";
import { MotionProvider } from "@/components/motion-provider";
import { BottomTabs, Sidebar } from "@/components/shell/nav";
import { ScoreBug } from "@/components/shell/score-bug";
import "./globals.css";

const shoulders = Big_Shoulders({ variable: "--font-shoulders", subsets: ["latin"], axes: ["opsz"], adjustFontFallback: false });
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: { default: "FPL Edge", template: "%s | FPL Edge" },
  description: "Fantasy Premier League projections, captaincy, transfers and matchups from shot-level data.",
  applicationName: "FPL Edge",
  appleWebApp: { capable: true, title: "FPL Edge", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0b1626",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${shoulders.variable} ${archivo.variable} antialiased`}>
      <body>
        <MotionProvider>
          <div className="md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
            <Sidebar />
            <div className="min-w-0 pb-[calc(var(--tab-h)+env(safe-area-inset-bottom))] md:pb-0">
              <ScoreBug />
              <main className="mx-auto w-full max-w-[76rem] px-4 pt-5 pb-12 md:px-8 md:pt-8">{children}</main>
            </div>
          </div>
          <BottomTabs />
        </MotionProvider>
      </body>
    </html>
  );
}
