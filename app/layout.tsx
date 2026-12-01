import type { Metadata, Viewport } from "next"

// Polices auto-hébergées (fontsource) : le studio fonctionne hors ligne.
import "@fontsource-variable/space-grotesk"
import "@fontsource-variable/inter"
import "@fontsource/ibm-plex-mono/400.css"
import "@fontsource/ibm-plex-mono/500.css"

import "./globals.css"

export const metadata: Metadata = {
  title: "AI FILM STUDIO",
  description:
    "Studio de production de courts-métrages IA : Claude écrit, Blender met en scène, Higgsfield, WanGP ou Magnific rendent.",
}

export const viewport: Viewport = { themeColor: "#0a0a0b" }

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" data-theme="default-dark" className="dark font-sans antialiased">
      <body className="min-h-svh bg-background text-foreground">
        {children}
      </body>
    </html>
  )
}
