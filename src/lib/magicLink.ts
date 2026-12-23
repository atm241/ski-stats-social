import "server-only";
import { AVATAR_COLORS, AVATAR_EMOJI } from "./avatars";
import { APP_NAME } from "./brand";
import { prisma } from "./db";
import { sendEmail } from "./email";
import { hashToken, newToken, newUploadToken } from "./tokens";

const LINK_TTL_MS = 15 * 60 * 1000;
const MAX_LINKS_PER_WINDOW = 5;

export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null;
}

export type LinkRequest = { ok: true; devLink?: string } | { ok: false; error: string };

/**
 * `app`: the link signs the phone app in (it ends in a gapr:// deep link carrying an API token).
 * `next`: a path on this site to land on afterwards (e.g. the invite that sent them to sign in).
 */
export async function requestLoginLink(email: string, opts: { app?: boolean; next?: string | null } = {}): Promise<LinkRequest> {
  const recent = await prisma.loginToken.count({ where: { email, createdAt: { gt: new Date(Date.now() - LINK_TTL_MS) } } });
  if (recent >= MAX_LINKS_PER_WINDOW) return { ok: false, error: "Too many sign-in emails. Try again in a few minutes." };

  const token = newToken();
  await prisma.loginToken.create({ data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + LINK_TTL_MS) } });
  const link = `${appUrl()}/auth/verify?token=${token}${opts.app ? "&app=1" : ""}${opts.next ? `&next=${encodeURIComponent(opts.next)}` : ""}`;
  const escapedLink = link.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const delivered = await sendEmail({
    to: email,
    subject: `Your ${APP_NAME} sign-in link`,
    text: `Tap to sign in to ${APP_NAME}:\n\n${link}\n\nThe link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.`,
    // Swiss Paper, the site's default theme (globals.css): mail apps can't read its CSS variables
    html: `<div style="background:#f6f5f1;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
      <div style="max-width:440px;margin:0 auto;padding:28px;background:#ffffff;border:1px solid #dad6cb;border-radius:12px">
        <h2 style="margin:0 0 12px;font-size:20px;color:#161c26">Sign in to ${APP_NAME}</h2>
        <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#4e596b">Tap the button to sign in. The link works once and expires in 15 minutes.</p>
        <a href="${escapedLink}" style="display:inline-block;padding:12px 22px;background:#cf3c1f;color:#ffffff;font-weight:600;font-size:15px;text-decoration:none;border-radius:8px">Sign in to ${APP_NAME}</a>
        <p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#6b7688;word-break:break-all">Or paste this link: ${escapedLink}</p>
        <p style="margin:12px 0 0;font-size:12px;line-height:1.5;color:#6b7688">If you didn't ask for this, ignore this email.</p>
      </div>
    </div>`,  });
  // Without an email provider in dev, hand the link back so the page can show it.
  return { ok: true, devLink: !delivered && process.env.NODE_ENV !== "production" ? link : undefined };
}

/** Consumes a link token. Returns the user (created on first sign-in) or null if invalid/expired/used. */
export async function redeemLoginLink(token: string) {
  const row = await prisma.loginToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!row || row.usedAt || row.expiresAt < new Date()) return null;
  // Conditional update so two concurrent redemptions can't both succeed.
  const { count } = await prisma.loginToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (count !== 1) return null;

  const existing = await prisma.user.findUnique({ where: { email: row.email } });
  if (existing) return { user: existing, isNew: false };

  const base = row.email.split("@")[0].toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 16).padEnd(3, "0");
  let username = base;
  for (let n = 2; await prisma.user.findUnique({ where: { username } }); n++) username = `${base}${n}`;
  const colors = Object.keys(AVATAR_COLORS);
  const user = await prisma.user.create({
    data: {
      email: row.email,
      uploadToken: newUploadToken(),
      username,
      displayName: base,
      avatar: AVATAR_EMOJI[Math.floor(Math.random() * AVATAR_EMOJI.length)],
      color: colors[Math.floor(Math.random() * colors.length)],
    },
  });
  return { user, isNew: true };
}
