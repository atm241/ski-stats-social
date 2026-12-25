import type { Metadata } from "next";
import { Upload } from "lucide-react";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { AccountMenu } from "@/components/AccountMenu";
import { ActivityBell } from "@/components/ActivityBell";
import { Logo } from "@/components/Art";
import { Avatar } from "@/components/Avatar";
import { KeepTheme } from "@/components/KeepTheme";
import { LegalLinks } from "@/components/Legal";
import { MainNav, TabBar } from "@/components/MainNav";
import { unreadCount } from "@/lib/activity";
import { currentUser } from "@/lib/auth";
import { APP_NAME, APP_SHORT_NAME, TAGLINE } from "@/lib/brand";
import { FEATURES } from "@/lib/features";
import { appUrl } from "@/lib/magicLink";
import { isModerator, openReportCount } from "@/lib/moderation";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const THEME_BOOTSTRAP = `try{var t=localStorage.getItem("gapr-theme");if(t==="obsidian"||t==="alpenglow"){document.documentElement.dataset.theme=t;}}catch{}`;

/** Read per request, not at build time: the Docker image is built without APP_URL, and link previews need real addresses. */
export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(appUrl()),
    title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
    description: TAGLINE,
    manifest: "/manifest.webmanifest",
    openGraph: { siteName: APP_NAME, type: "website" },
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await currentUser();
  const [reports, unread] = await Promise.all([isModerator(user) ? openReportCount() : null, user ? unreadCount(user) : 0]);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body className={`${geist.variable} ${geistMono.variable} relative min-h-screen antialiased`}>
        <KeepTheme />
        <a href="#content" className="btn-primary sr-only focus:not-sr-only focus:fixed! focus:top-2 focus:left-2 focus:z-50">
          Skip to content
        </a>
        <header className="sticky top-0 z-30 border-b border-line bg-bg">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
            <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight" title={APP_NAME}>
              <Logo className="h-7 w-7" />
              {APP_SHORT_NAME}
            </Link>
            <MainNav username={user?.username} />
            <div className="ml-auto flex items-center gap-3">
              {user ? (
                <>
                  <Link href="/upload" className="btn-primary relative px-3! py-1.5! font-semibold after:absolute after:-inset-1 pointer-coarse:min-h-9!">
                    <Upload size={14} aria-hidden />
                    Upload
                  </Link>
                  <ActivityBell unread={unread} />
                  <AccountMenu name={user.displayName} username={user.username} reports={reports}>
                    <Avatar user={user} size={32} />
                  </AccountMenu>
                </>
              ) : (
                <Link href="/login" className="btn-primary relative px-3.5! py-1.5! font-semibold after:absolute after:-inset-1 pointer-coarse:min-h-9!">
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </header>
        <main id="content" tabIndex={-1} className="mx-auto max-w-6xl px-4 pt-6 pb-16 outline-none">{children}</main>
        <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line px-4 pt-6 pb-24 text-xs text-ink-faint md:pb-6">
          <span>
            Resort boundaries © <a className="underline hover:text-ink" href="https://openskimap.org">OpenSkiMap</a> / OpenStreetMap contributors (ODbL).
          </span>
          <nav aria-label="About" className="flex flex-wrap gap-x-4 gap-y-1">
            <LegalLinks />
            {FEATURES.passes && (
              <Link href="/pricing" className="text-ink-soft underline hover:text-accent">
                Pricing
              </Link>
            )}
          </nav>
        </footer>
        <TabBar username={user?.username} />
      </body>
    </html>
  );
}
