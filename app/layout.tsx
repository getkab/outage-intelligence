import type { Metadata } from "next";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./globals.css";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: SITE.name,
  description: "Vendor outage status for managed service providers, taken from each vendor's own official status source.",
  metadataBase: new URL(SITE.url),
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: { title: SITE.name, description: "Which technology vendors report an outage right now, from each vendor's own official status source. Free, no account.", url: SITE.url, siteName: SITE.name, type: "website" },
};

const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("koi.theme")||"system";var light=t==="light"||(t==="system"&&window.matchMedia("(prefers-color-scheme: light)").matches);if(location.pathname.indexOf("/tv")===0)light=false;document.documentElement.setAttribute("data-theme",light?"light":"dark");}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Sets the theme before the first paint so the page never flashes the wrong colors. The wall display is always dark. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
