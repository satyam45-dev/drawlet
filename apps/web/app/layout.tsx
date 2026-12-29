import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { WakeServer } from "@/components/WakeServer";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const description =
  "Share a room and draw on one canvas live. Ask the assistant to sketch, review or edit the diagram.";

export const metadata: Metadata = {
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-touch-icon.png",
  },
  title: "Drawlet: a shared whiteboard with an assistant that draws",
  description,
  openGraph: {
    title: "Drawlet: a shared whiteboard with an assistant that draws",
    description,
    type: "website",
    siteName: "Drawlet",
  },
  twitter: { card: "summary_large_image", title: "Drawlet", description },
};

export const viewport = { themeColor: [
  { media: "(prefers-color-scheme: light)", color: "#fafafa" },
  { media: "(prefers-color-scheme: dark)", color: "#141415" },
] };

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var t=localStorage.getItem('theme')||(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.classList.toggle('dark',t==='dark')})()`,
          }}
        />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} font-sans antialiased`}>
        <a href="#main" className="skip-link">Skip to content</a>
        <WakeServer />
        {children}
      </body>
    </html>
  );
}
