import "server-only";
import { announcePowder, type PowderNews } from "./activity";
import { prisma } from "./db";
import { snowReport } from "./snowReport";
import { bestMorning } from "./snowReportShared";

/** Tells people when a mountain they starred is due a lot of snow. */

/** Forecast for the next three ski days that's worth an alert, inches. Also in ACTIVITY_HINT. */
export const POWDER_IN = 8;
/** One alert per mountain per storm: a forecast that grows, or slips a day, isn't news again. */
const QUIET_MS = 4 * 86_400_000;
/** No alerts at night, by the mountain's clock. The next check after 7am sends them. */
const FIRST_HOUR = 7;
const LAST_HOUR = 20;
const CHECK_MS = 60 * 60_000;

export async function checkPowder(now = Date.now()): Promise<void> {
  const wanted = { user: { suspendedAt: null, NOT: { notifyOff: { has: "powder" } } } };
  if (!(await prisma.favoriteMountain.count({ where: wanted, take: 1 }))) return; // nobody to tell: don't use up forecast calls
  const report = await snowReport();
  const due = new Map<string, PowderNews>();
  for (const m of report?.mountains ?? []) {
    const hour = new Date(now + m.utcOffsetSec * 1000).getUTCHours();
    if (hour < FIRST_HOUR || hour > LAST_HOUR || m.next72In == null || m.next72In < POWDER_IN) continue;
    due.set(m.slug, { mountain: m.slug, snowIn: m.next72In, bestDate: bestMorning(m.days.slice(0, 3), 1)?.date ?? null });
  }
  if (!due.size) return;

  const mountain = { in: [...due.keys()] };
  const [favorites, told] = await Promise.all([
    prisma.favoriteMountain.findMany({ where: { ...wanted, mountain } }),
    prisma.notification.findMany({ where: { kind: "powder", mountain, createdAt: { gt: new Date(now - QUIET_MS) } }, select: { userId: true, mountain: true } }),
  ]);
  const already = new Set(told.map((n) => `${n.userId}:${n.mountain}`));
  const news = new Map<string, PowderNews[]>();
  for (const f of favorites) if (!already.has(`${f.userId}:${f.mountain}`)) news.set(f.userId, [...(news.get(f.userId) ?? []), due.get(f.mountain)!]);
  const today = new Date(now).toISOString().slice(0, 10);
  for (const [userId, list] of news) await announcePowder(userId, list, today).catch((e) => console.error("powder alert failed", e));
}

/** Checks every hour for as long as the server runs. */
export function startPowderAlerts() {
  const check = () => void checkPowder().catch((e) => console.error("powder check failed", e));
  setTimeout(check, 60_000).unref();
  setInterval(check, CHECK_MS).unref();
}
