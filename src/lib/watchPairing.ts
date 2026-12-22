import "server-only";
import { createApiToken } from "./auth";
import { prisma } from "./db";
import { hashToken, newToken, newWatchCode } from "./tokens";

/**
 * Connects the Apple Watch app to an account without typing a password on a watch: the watch shows a
 * short code, someone signed in enters it on their phone or the website, and the watch (which holds a
 * secret of its own) picks up an API token. Nothing personal is built into the watch app.
 */
export const PAIRING_MS = 10 * 60_000;

export async function startPairing(now = new Date()) {
  await prisma.watchPairing.deleteMany({ where: { expiresAt: { lte: now } } });
  const secret = newToken();
  const code = newWatchCode();
  await prisma.watchPairing.create({ data: { code, secretHash: hashToken(secret), expiresAt: new Date(now.getTime() + PAIRING_MS) } });
  return { code: code.toUpperCase(), secret, expiresInS: PAIRING_MS / 1000 };
}

/** Links the watch showing `code` to this account. False if no watch is waiting with that code. */
export async function approvePairing(userId: string, rawCode: string, now = new Date()) {
  const code = rawCode.toLowerCase().replace(/[^a-z0-9]/g, "");
  const { count } = await prisma.watchPairing.updateMany({ where: { code, userId: null, expiresAt: { gt: now } }, data: { userId } });
  return count === 1;
}

export type Claim = { status: "waiting" } | { status: "expired" } | { status: "connected"; token: string; username: string };

/** What the watch asks every few seconds. The token is handed out once: the pairing is deleted with it. */
export async function claimPairing(secret: string, now = new Date()): Promise<Claim> {
  const row = await prisma.watchPairing.findUnique({ where: { secretHash: hashToken(secret) }, include: { user: true } });
  if (!row || row.expiresAt <= now) return { status: "expired" };
  if (!row.user) return { status: "waiting" };
  // whoever deletes the row gets the token, so two requests at once can't both
  const { count } = await prisma.watchPairing.deleteMany({ where: { id: row.id } });
  if (count !== 1) return { status: "expired" };
  return { status: "connected", token: await createApiToken(row.user.id, "Apple Watch"), username: row.user.username };
}
