import type { Metadata } from "next";
import { Upload } from "lucide-react";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { Logo } from "@/components/Art";
import { NavLink } from "@/components/NavLink";
import { currentUser } from "@/lib/auth";
import { APP_NAME, APP_SHORT_NAME, TAGLINE } from "@/lib/brand";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const THEME_BOOTSTRAP = `try{if(localStorage.getItem("gapr-theme")==="alpenglow"){document.documentElement.dataset.theme="alpenglow";}}catch{}`;

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: TAGLINE,
  manifest: "/manifest.webmanifest",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await currentUser();
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body className={`${geist.variable} ${geistMono.variable} relative min-h-screen antialiased`}>
        {/* Subtle topographic contour texture (hidden in ?embed=1 mobile webview) */}
        <div
          data-embed-hide
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 z-0 h-96 overflow-hidden opacity-[0.04]"
        >
          <svg className="h-full w-full" viewBox="0 0 1200 400" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
            <path d="M-50 320C140 240 280 290 460 210C640 130 780 190 980 110C1120 55 1210 85 1260 40" stroke="var(--color-ink)" strokeWidth="1.2" />
            <path d="M-50 360C160 270 310 325 490 245C670 165 810 225 1010 145C1140 95 1220 120 1260 80" stroke="var(--color-ink)" strokeWidth="1" />
            <path d="M-50 280C120 205 260 250 430 175C610 95 750 155 950 75C1090 20 1190 50 1260 10" stroke="var(--color-accent)" strokeWidth="1" />
            <path d="M-50 235C110 165 240 210 405 135C585 55 725 115 920 38C1050 -12 1170 15 1260 -20" stroke="var(--color-ink)" strokeWidth="0.8" />
          </svg>
        </div>
        <header className="sticky top-0 z-30 border-b border-line/80 bg-bg/80 backdrop-blur-xl">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
            <Link href="/" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
              <Logo className="h-7 w-7" />
              <span className="hidden sm:inline" title={APP_NAME}>
                {APP_SHORT_NAME}
              </span>
            </Link>
            <nav aria-label="Primary" className="flex items-center gap-1 text-[13px] sm:text-sm">
              {user && (
                <span className="hidden sm:inline">
                  <NavLink href="/">Feed</NavLink>
                </span>
              )}
              <NavLink href="/leaderboard">Leaderboard</NavLink>
              <NavLink href="/mountains">3D</NavLink>
              <span className="hidden md:inline">
                <NavLink href="/explore">Atlas</NavLink>
              </span>
              <span className="hidden md:inline">
                <NavLink href="/trips/plan">Plan</NavLink>
              </span>
              {user && (
                <span className="hidden lg:inline">
                  <NavLink href="/people">People</NavLink>
                </span>
              )}
              {user ? (
                <>
                  <NavLink href={`/u/${user.username}`}>Stats</NavLink>
                  <Link href="/upload" className="btn-primary ml-1.5 px-2.5! py-1.5! font-semibold sm:ml-2 sm:px-3.5!" aria-label="Upload">
                    <Upload size={14} aria-hidden />
                    <span className="hidden sm:inline">Upload</span>
                  </Link>
                  <Link href="/settings" className="ml-1.5 rounded-full transition-opacity hover:opacity-90 sm:ml-2" aria-label="Settings">
                    <Avatar user={user} size={32} />
                  </Link>
                </>
              ) : (
                <Link href="/login" className="btn-primary ml-2 px-3.5! py-1.5! font-semibold">
                  Sign in
                </Link>
              )}
            </nav>
          </div>
        </header>
        <main className="relative z-10 mx-auto max-w-6xl px-4 pt-6 pb-20">{children}</main>
        <footer className="relative z-10 mx-auto max-w-6xl border-t border-line px-4 py-6 text-xs text-ink-faint">
          Resort boundaries © <a className="underline hover:text-ink-soft" href="https://openskimap.org">OpenSkiMap</a> / OpenStreetMap contributors (ODbL).
        </footer>
      </body>
    </html>
  );
}
