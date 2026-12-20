import type { Metadata } from "next";
import { Upload } from "lucide-react";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { Logo } from "@/components/Art";
import { MoreMenu } from "@/components/MoreMenu";
import { NavLink } from "@/components/NavLink";
import { currentUser } from "@/lib/auth";
import { APP_NAME, APP_SHORT_NAME, TAGLINE } from "@/lib/brand";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const THEME_BOOTSTRAP = `try{var t=localStorage.getItem("gapr-theme");if(t==="obsidian"||t==="alpenglow"){document.documentElement.dataset.theme=t;}}catch{}`;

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
        <header className="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
            <Link href="/" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
              <Logo className="h-7 w-7" />
              <span className="hidden sm:inline" title={APP_NAME}>
                {APP_SHORT_NAME}
              </span>
            </Link>
            <nav aria-label="Primary" className="flex min-w-0 items-center gap-0.5 text-[13px] whitespace-nowrap sm:gap-1 sm:text-sm">
              {user && (
                <span className="hidden sm:inline">
                  <NavLink href="/">Feed</NavLink>
                </span>
              )}
              <NavLink href="/leaderboard">
                <span className="sm:hidden">Ranks</span>
                <span className="hidden sm:inline">Leaderboard</span>
              </NavLink>
              <NavLink href="/mountains">Mountains</NavLink>
              {user && (
                <span className="hidden sm:inline">
                  <NavLink href={`/u/${user.username}`}>Stats</NavLink>
                </span>
              )}
              <MoreMenu signedIn={!!user} username={user?.username} />
              {user ? (
                <>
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
        <footer className="relative z-10 mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-6 text-xs text-ink-faint">
          <span>
            Resort boundaries © <a className="underline hover:text-ink-soft" href="https://openskimap.org">OpenSkiMap</a> / OpenStreetMap contributors (ODbL).
          </span>
          <Link href="/pricing" className="font-medium text-ink-soft underline hover:text-accent">
            Pricing
          </Link>
        </footer>
      </body>
    </html>
  );
}
