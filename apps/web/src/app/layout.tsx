import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { ThemeProvider } from "@/hooks/use-theme";
import { ThemedToaster } from "@/components/themed-toaster";
import { WhatsAppHelper } from "@/components/WhatsAppHelper";
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  MODE_STORAGE_KEY,
  MODES,
  STORAGE_KEY,
  THEME_IDS,
} from "@/lib/themes";

const outfit = Outfit({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://aisology.win"),
  applicationName: "AISOLOGY",
  authors: [{ name: "Aishlee Technology", url: "https://aisology.win" }],
  creator: "Aishlee Technology",
  publisher: "Aishlee Technology",
  category: "education",
  alternates: {
    canonical: "https://aisology.win",
    languages: {
      "en-IN": "https://aisology.win",
      "ta-IN": "https://aisology.win",
    },
  },
  title: {
    default: "AISOLOGY — The Study of Super-Intelligence | aisology.win · Aishlee Technology",
    template: "%s | AISOLOGY — The Study of Super-Intelligence · aisology.win",
  },
  description:
    "AISOLOGY — The Study of Super-Intelligence by Aishlee Technology (aisology.win). LKG–12 coaching, 365×8 lessons, NEET/JEE/TNPSC mock exams, bilingual AI tutor & college admissions (Ages 3–25).",
  keywords: [
    "AISOLOGY",
    "aisology.win",
    "The Study of Super-Intelligence",
    "Aishlee Technology",
    "Smart Learning, Coaching & Admissions",
    "Ages 3–25 Education Consultancy",
    "TNEA NEET College Admissions",
    "educational platform",
    "AI study platform",
    "300x8 structured lessons",
    "TNPSC Group 4 mock test",
    "NEET Tamil Nadu preparation",
    "Samacheer Kalvi Class 10 12",
    "TNEA cutoff calculator",
    "revision formula vault",
  ],
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
    },
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    alternateLocale: ["ta_IN"],
    url: "https://aisology.win",
    siteName: "AISOLOGY — The Study of Super-Intelligence",
    title: "AISOLOGY — The Study of Super-Intelligence | aisology.win · Aishlee Technology",
    description:
      "AISOLOGY — The Study of Super-Intelligence by Aishlee Technology (aisology.win). LKG–12 coaching, 365×8 daily plans, NEET/JEE/TNPSC mocks, bilingual AI tutor & admissions.",
    images: [
      {
        url: "https://cdn.aisology.win/logo.png",
        width: 512,
        height: 512,
        alt: "AISOLOGY — The Study of Super-Intelligence · aisology.win · Aishlee Technology",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "AISOLOGY — The Study of Super-Intelligence | aisology.win",
    description:
      "AISOLOGY — The Study of Super-Intelligence by Aishlee Technology (aisology.win) for Ages 3–25 learning, exams & college admissions.",
    images: ["https://cdn.aisology.win/logo.png"],
  },
  icons: {
    icon: [{ url: "https://cdn.aisology.win/logo.png" }],
  },
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: "#020617",
  colorScheme: "dark light",
};

// Inline boot script — runs before React hydrates so the user's
// chosen accent (data-theme) AND mode (data-mode) are on the <html>
// element before first paint. Without this every page load flashes
// the server-rendered defaults for a frame before the React tree
// mounts and applies the picked values.
//
// Kept dependency-free (no imports, no JSX) — must be a string the
// browser can run as a single <script>. Knowledge of valid ids is
// sourced from the THEME_IDS / MODES constants so adding one doesn't
// silently break the boot path.
const THEME_BOOT_SCRIPT = `
(function(){
  var d = document.documentElement;
  try {
    var THEME_KEY = ${JSON.stringify(STORAGE_KEY)};
    var THEME_DEFAULT = ${JSON.stringify(DEFAULT_THEME)};
    var THEMES = ${JSON.stringify(THEME_IDS)};
    var savedTheme = localStorage.getItem(THEME_KEY);
    d.dataset.theme = THEMES.indexOf(savedTheme) !== -1 ? savedTheme : THEME_DEFAULT;

    var MODE_KEY = ${JSON.stringify(MODE_STORAGE_KEY)};
    var MODE_DEFAULT = ${JSON.stringify(DEFAULT_MODE)};
    var MODES = ${JSON.stringify(MODES)};
    var savedMode = localStorage.getItem(MODE_KEY);
    d.dataset.mode = MODES.indexOf(savedMode) !== -1 ? savedMode : MODE_DEFAULT;
  } catch (_e) {
    d.dataset.theme = ${JSON.stringify(DEFAULT_THEME)};
    d.dataset.mode = ${JSON.stringify(DEFAULT_MODE)};
  }
})();
`;

import { AutoSessionSync } from "@/components/AutoSessionSync";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme={DEFAULT_THEME}
      data-mode={DEFAULT_MODE}
      className={`${outfit.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Organization",
                  "@id": "https://aisology.win/#company",
                  name: "Aishlee Technology",
                  url: "https://aisology.win",
                  email: "support@aisology.win",
                },
                {
                  "@type": "EducationalOrganization",
                  "@id": "https://aisology.win/#organization",
                  name: "AISOLOGY",
                  alternateName: "AISOLOGY — The Study of Super-Intelligence",
                  url: "https://aisology.win",
                  logo: "https://cdn.aisology.win/logo.png",
                  slogan: "The Study of Super-Intelligence",
                  parentOrganization: { "@id": "https://aisology.win/#company" },
                  email: "support@aisology.win",
                },
                {
                  "@type": "WebSite",
                  "@id": "https://aisology.win/#website",
                  name: "AISOLOGY — The Study of Super-Intelligence",
                  url: "https://aisology.win",
                  publisher: { "@id": "https://aisology.win/#company" },
                },
              ],
            }),
          }}
        />
        <Script
          id="theme-boot"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }}
        />
      </head>
      <body className="min-h-full bg-background text-foreground font-sans">
        <ThemeProvider>
          <AutoSessionSync />
          {children}
          <ThemedToaster />
          <WhatsAppHelper />
        </ThemeProvider>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js').catch(function(e){});
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
