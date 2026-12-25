/**
 * Draws every app and browser icon from the logo in src/lib/brand.ts. Run it after changing the logo.
 *
 *   npx tsx scripts/build-icons.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { LOGO } from "../src/lib/brand";

interface Colors {
  tile: string;
  helmet: string;
  goggles: string;
}

/** The main icon is red so it stands out on a Home Screen. The other two match the app's dark themes. */
const RED: Colors = { tile: "#cf3c1f", helmet: "#f6f5f1", goggles: "#161c26" };
const SLATE: Colors = { tile: "#1e222a", helmet: "#edf0f5", goggles: "#4ea8de" };
const ALPENGLOW: Colors = { tile: "#211d2d", helmet: "#e7dff5", goggles: "#ff7a59" };

/** Centre of the drawn logo, which reaches from 7 to 98 across and 7 to 93 down. */
const CENTER = "translate(50 50) scale(SCALE) translate(-52.5 -50)";

const mark = (c: Pick<Colors, "helmet" | "goggles">, scale: number) =>
  `<g transform="${CENTER.replace("SCALE", String(scale))}">
    <path d="${LOGO.helmet}" fill="${c.helmet}"/>
    <path d="${LOGO.goggles}" fill="${c.goggles}"/>
  </g>`;

const svg = (body: string, comment = "") => `${comment}<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  ${body}
</svg>
`;
const square = (c: Colors, scale = 0.76) => svg(`<rect width="100" height="100" fill="${c.tile}"/>\n  ${mark(c, scale)}`);
const rounded = (c: Colors, comment = "") => svg(`<rect width="100" height="100" rx="20" fill="${c.tile}"/>\n  ${mark(c, 0.86)}`, comment);

const png = (source: string, size: number, opaque: boolean) => {
  const image = sharp(Buffer.from(source), { density: (72 * size) / 100 }).resize(size, size);
  return (opaque ? image.removeAlpha() : image).png().toBuffer();
};

/** An .ico that holds PNGs, which every current browser reads. */
async function ico(source: string, sizes: number[]) {
  const images = await Promise.all(sizes.map((size) => png(source, size, false)));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  images.forEach((image, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(sizes[i], at);
    head.writeUInt8(sizes[i], at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(image.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += image.length;
  });
  return Buffer.concat([head, ...images]);
}

async function main() {
  const web = join("src", "app");
  const mobile = join("mobile", "assets");
  const watch = join("mobile", "watchos", "GaprWatch", "Assets.xcassets", "AppIcon.appiconset");
  const tab = rounded(RED);

  writeFileSync(join(web, "icon.svg"), rounded(RED, "<!-- Made by scripts/build-icons.ts. -->\n"));
  writeFileSync(join(web, "favicon.ico"), await ico(tab, [16, 32, 48]));
  writeFileSync(join(web, "apple-icon.png"), await png(square(RED), 180, true));

  writeFileSync(join(mobile, "icon.svg"), square(RED));
  writeFileSync(join(mobile, "icon.png"), await png(square(RED), 1024, true));
  writeFileSync(join(mobile, "icon-alpine-slate.png"), await png(square(SLATE), 1024, true));
  writeFileSync(join(mobile, "icon-alpenglow.png"), await png(square(ALPENGLOW), 1024, true));
  writeFileSync(join(mobile, "favicon.png"), await png(tab, 48, false));
  writeFileSync(join(watch, "AppIcon.png"), await png(square(RED, 0.7), 1024, true));

  // Android crops to its own shape, so the logo stays inside the middle 61%.
  writeFileSync(join(mobile, "android-icon-background.png"), await png(svg(`<rect width="100" height="100" fill="${RED.tile}"/>`), 512, true));
  writeFileSync(join(mobile, "android-icon-foreground.png"), await png(svg(mark(RED, 0.52)), 512, false));
  writeFileSync(join(mobile, "android-icon-monochrome.png"), await png(svg(mark({ helmet: "#fff", goggles: "#fff" }, 0.52)), 432, false));
}

void main();
