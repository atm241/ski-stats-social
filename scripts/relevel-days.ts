/**
 * Corrects saved days whose altitude jumped partway through (see src/lib/analysis/level.ts).
 * Without --apply it only lists what would change. Back up the database before applying.
 *
 *   npm run days:relevel
 *   npm run days:relevel -- --apply
 */
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { relevelDays } from "../src/lib/relevelDays";

const apply = process.argv.includes("--apply");
const { checked, changed } = await relevelDays({ apply });

const ft = (m: number) => `${Math.round(m * 3.28084).toLocaleString("en-US")} ft`;
const mi = (m: number) => `${(m / 1609.344).toFixed(1)} mi`;
const mph = (mps: number) => `${(mps * 2.23694).toFixed(1)} mph`;
for (const { id, localDate, resortName, before: b, after: a } of changed) {
  console.log(`\n${localDate} ${resortName} (${id})`);
  console.log(`  high point  ${ft(b.peakEleM)} -> ${ft(a.peakEleM)}`);
  console.log(`  vertical    ${ft(b.verticalM)} -> ${ft(a.verticalM)}`);
  console.log(`  distance    ${mi(b.distanceM)} -> ${mi(a.distanceM)}`);
  console.log(`  top speed   ${mph(b.maxSpeedMps)} -> ${mph(a.maxSpeedMps)}`);
  console.log(`  runs/lifts  ${b.runCount}/${b.liftCount} -> ${a.runCount}/${a.liftCount}`);
}
console.log(`\nChecked ${checked} days. ${changed.length} ${apply ? "corrected" : "would change. Nothing was saved; add --apply to correct them"}.`);
await prisma.$disconnect();
