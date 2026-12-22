import type { Metadata } from "next";
import { Upload } from "lucide-react";
import { Barlow, Barlow_Condensed } from "next/font/google";
import Link from "next/link";
import { AccountMenu } from "@/components/AccountMenu";
import { Logo } from "@/components/Art";
import { Avatar } from "@/components/Avatar";
import { MainNav, TabBar } from "@/components/MainNav";
import { currentUser } from "@/lib/auth";
import { APP_NAME, APP_SHORT_NAME, TAGLINE } from "@/lib/brand";
import "./globals.css";

const body = Barlow({ variable: "--font-body", subsets: ["latin", "latin-ext"], weight: ["400", "500", "600", "700"] });
const sign = Barlow_Condensed({ variable: "--font-sign", subsets: ["latin", "latin-ext"], weight: ["600", "700"] });

// Before first paint: the saved theme, or Paper for people whose device is set to light. The phone
// app's web views (?embed=1) keep the app's own theme.
const THEME_BOOTSTRAP = `try{var t=localStorage.getItem("gapr-theme");if(t==="alpenglow"||t==="paper"){document.documentElement.dataset.theme=t;}else if(!t&&!/[?&]embed=1/.test(location.search)&&matchMedia("(prefers-color-scheme: light)").matches){document.documentElement.dataset.theme="paper";}}catch{}`;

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
      <body className={`${body.variable} ${sign.variable} relative min-h-screen antialiased`}>
        <header className="sticky top-0 z-30 border-b border-line bg-bg">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
            <Link href="/" className="flex items-center gap-2 font-display text-xl font-bold" title={APP_NAME}>
              <Logo className="h-7 w-7" />
              {APP_SHORT_NAME}
            </Link>
            <MainNav username={user?.username} />
            <div className="ml-auto flex items-center gap-3">
              {user ? (
                <>
                  <Link href="/upload" className="btn-primary px-3! py-1.5!">
                    <Upload size={15} aria-hidden />
                    Upload
                  </Link>
                  <AccountMenu name={user.displayName} username={user.username}>
                    <Avatar user={user} size={32} />
                  </AccountMenu>
                </>
              ) : (
                <Link href="/login" className="btn-primary px-3.5! py-1.5!">
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 pt-6 pb-16">{children}</main>
        <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line px-4 pt-6 pb-28 text-sm text-ink-soft md:pb-6">
          <span className="text-ink-faint">
            Resort maps ©{" "}
            <a className="underline hover:text-ink" href="https://openskimap.org">
              OpenSkiMap
            </a>{" "}
            and OpenStreetMap contributors (ODbL)
          </span>
          <Link href="/pricing" className="underline hover:text-ink">
            Pricing
          </Link>
        </footer>
        <TabBar username={user?.username} />
      </body>
    </html>
  );
}
