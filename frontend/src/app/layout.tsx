import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { AppShell } from "@/components/AppShell";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono-code",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Bastion — Security review",
  description: "Local-first security review console for self-hosted GitLab",
};

/**
 * Applied before first paint so a dark-theme reload never flashes white.
 * Light is the product default: only an explicit choice the user has made switches
 * the theme. The OS preference is deliberately NOT consulted — a dark-set machine
 * should still open Bastion in light until its owner says otherwise.
 */
const THEME_BOOTSTRAP = `(function(){try{var s=localStorage.getItem("bastion-theme");var t=s==="dark"?"dark":"light";var d=document.documentElement;d.setAttribute("data-theme",t);d.style.colorScheme=t;}catch(e){document.documentElement.setAttribute("data-theme","light");}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="light"
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body className="min-h-full bg-bg-primary text-primary">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
