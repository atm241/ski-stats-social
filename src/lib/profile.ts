import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { languageError } from "./contentFilter";
import { prisma } from "./db";

/** The name and username people see, changed from Settings on the website or from the app. */
export async function saveNames(userId: string, input: { displayName: unknown; username: unknown }): Promise<{ ok: true; username: string; displayName: string } | { ok: false; error: string }> {
  const username = String(input.username ?? "").trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return { ok: false, error: "Usernames are 3–20 letters, numbers or underscores." };
  const displayName = String(input.displayName ?? "").trim().slice(0, 40) || username;
  const rude = languageError(username, displayName);
  if (rude) return { ok: false, error: rude };
  try {
    await prisma.user.update({ where: { id: userId }, data: { username, displayName } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, error: "That username is taken." };
    throw e;
  }
  return { ok: true, username, displayName };
}
