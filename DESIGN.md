# Design System Specification: Gapr

## 1. Visual Theme & Atmosphere

**Product:** Gapr — Social ski & snowboard tracking, 3D mountain replays, crew leaderboards, and hyper-local Powcast snow forecasting.
**Tagline:** *"Your vert, your crew, one big leaderboard. All gapers welcome."*

**Aesthetic Direction — "Alpine Instrument meets Editorial Ski Journal":**
Gapr should feel like an elite backcountry GPS instrument (Suunto / Garmin / Slopes) fused with modern alpine editorial photography (Strava × Powder Magazine × *Lonely Mountains: Snow Riders*).

* **What to move away from:** Flat, generic dark-mode SaaS dashboards where every card looks like an identical grey table row.
* **What to lean into:** High-contrast nocturnal obsidian canvases punctuated by **luminous alpine sky accents**, bold oversized tabular telemetry (`+24,850 ft`, `52.4 mph`), tactile glassmorphic overlays floating above sunlit 3D terrain and crisp mountain photography, and unmistakable ski-trail color coding (green circle, blue square, black diamond, double-black orange).
* **Emotional Vibe:** Crisp high-altitude air at 8:30 AM first chair — sharp, athletic, playful with friends, and visually magnetic when screenshotted or shared in a group chat.

---

## 2. Color Palette & Roles

### Core Nocturnal Surfaces (Step-Up Elevation)
- **Obsidian Night (`#090B10`)** — Primary app canvas and deepest backdrop, softly lit from the top edge by a subtle alpine-sky radial wash (`rgba(92, 200, 255, 0.09)`).
- **Deep Slate (`#10141B`)** — Primary card and panel surfaces (`--color-surface`).
- **Elevated Graphite (`#171C25`)** — Raised interactive surfaces, nested stat tiles, inputs, and secondary buttons (`--color-raised`).
- **Hover Dusk (`#1D2330`)** — Active/hover state for interactive rows and tiles (`--color-hover`).
- **Hairline Ridge (`#222936`)** — Subtle 1px structural borders (`--color-line`).
- **Crisp Ridge (`#2E3646`)** — Emphasized borders on hover, focus, or active segmented controls (`--color-line-strong`).

### Ink & Typography Hierarchy
- **Fresh Snow (`#E8EDF5`)** — Primary headings, hero metrics, and body copy (`--color-ink`).
- **Alpine Mist (`#8B95A8`)** — Secondary metadata, resort sublabels, timestamps, and uppercase micro-labels (`--color-ink-soft`).
- **Slate Shadow (`#5D6678`)** — Tertiary units (`ft`, `mph`, `runs`), placeholders, and muted icons (`--color-ink-faint`).

### Signature Brand & Telemetry Accents
- **Glacier Ice (`#5CC8FF`)** — Primary brand accent, primary CTAs, active tabs, and vertical-feet (`vert`) highlights. Hover/active state: **Bluebird Cyan (`#2EB4F5`)**; subtle tint fill: `rgba(92, 200, 255, 0.12)`.
- **Alpenglow Coral (`#FF7A59`)** — High-energy secondary accent for top speed (`mph`), hot streaks, podium badges, and live recording pulse.
- **Summit Emerald (`#34D399`)** — Positive snow totals, vertical gain callouts on share cards, healthy status, and easy/green trails.
- **Chairlift Violet (`#A78BFA`)** — Lift segments, chairlift time, and gondola/tram telemetry.
- **Skin-Track Amber (`#FBBF24`)** — Backcountry uphill vertical, tour stats, and caution/review flags.
- **Avalanche Red (`#F87171`)** — Destructive actions, stop recording, and critical warnings.

### North American Trail Difficulty Tokens
- **Green Circle (Novice / Easy):** `#34D399`
- **Blue Square (Intermediate):** `#3B82F6`
- **Black Diamond (Advanced / Expert):** `#E5E7EB` (high-contrast silver-white on dark UI, or `#0B0E14` diamond badge on light snow surfaces)
- **Extreme / Freeride / Park:** `#FB923C`

### 3D Mountain (Viewport Only)
An aerial photo you can fly around, not a toy model. Sunlit snow is white, shadows are soft blue (never navy), forest is near-black green, rock is weathered brown-grey, and the tile's edges dissolve into valley mist.
- Cliffs, chutes and gullies have their real shape, from lidar (`src/lib/mountain/ground.ts`), drawn finely only near the camera. Everything smaller lives in images (`src/lib/mountain/surface.ts`). Snow sits on the ledges and rock shows on the faces. No faceted shading, no oversized props, no real-time shadow maps.
- Trees and lifts are close to life size. Trail colours are the only saturated thing on the mountain: clear lines from afar, a light tint up close that takes the light of the snow under it, so a trail never flattens a slope.
- Budget: about 1 million triangles a frame on a computer and 400,000 on a phone, close-ups included (trees are the bulk of it), and nothing drawn while the view is still.

---

## 3. Typography Rules

- **Primary Sans (`Geist`, fallback `Inter`, `system-ui`):** Used for navigation, resort names, captions, buttons, and editorial headers. Enable OpenType stylistic sets `"ss01", "cv11"` for crisp geometric clarity.
- **Telemetry Mono (`Geist Mono`, fallback `JetBrains Mono`):** Used for **every numerical statistic** (vertical feet, top speed, distance, run count, snow depth, date day-numbers, leaderboard rankings) with `font-variant-numeric: tabular-nums` and slightly tightened letter-spacing (`-0.02em`) so columns align like a cockpit altimeter.
- **Scale & Hierarchy:**
  - **Hero Metric / Vert Callout:** `44px–64px`, Bold/Black (`800–900`), tight line-height (`1.0`), Mono tabular.
  - **Page / Resort Title:** `28px–36px`, Bold (`700–800`), tracking `-0.025em`.
  - **Card Title / Skier Name:** `16px–18px`, SemiBold (`600`).
  - **Body & 1-Line Captions:** `14px–15px`, Regular (`400`), relaxed contrast.
  - **Micro-Labels (Stat Headers):** `12px`, Medium (`500`), sentence case, `--color-ink-soft`. Nothing people read is smaller than `12px`.
- **Contrast:** every text colour in `globals.css` (and `mobile/src/lib/theme.ts`, which must match) reaches 4.5:1 on the page, card and raised surfaces of its theme. Check all three themes before changing one.

---

## 4. Component Stylings

- **Ski-Day Feed Cards (Hero Unit):**
  - Rounded `16px–20px` containers (`#10141B`) with `1px solid #222936`, subtle top inner rim-light (`inset 0 1px 0 rgba(255,255,255,0.04)`), and soft deep shadow (`0 12px 32px -16px rgba(0,0,0,0.6)`).
  - Elevate beyond plain text rows: lead with visual momentum — either a compact 3D terrain thumbnail / elevation sparkline / uploaded mountain photo strip, a bold vertical-feet hero readout (`+21,400 ft`), compact telemetry pills (`14 runs · 48 mph · 18.2 mi`), and a punchy 1-line italicized caption.
- **Glassmorphic 3D & Map Overlays:**
  - Floating HUD controls over 3D replays or maps use `rgba(9, 11, 16, 0.72)` with `backdrop-filter: blur(16px)`, `1px solid rgba(255, 255, 255, 0.08)`, and pill radii (`9999px`).
- **Buttons:**
  - **Primary CTA:** Solid Glacier Ice (`#5CC8FF`) with Obsidian Night (`#090B10`) high-contrast bold text, `10px` radius (or full pill on mobile FABs). Hover shifts to `#2EB4F5`.
  - **Secondary / Ghost:** `#171C25` fill, `1px solid #222936`, `#E8EDF5` text; hover brightens border to `#2E3646` and surface to `#1D2330`.
- **Stat Chips & Badges:**
  - Compact `6px–8px` rounded pills (`#171C25`, `1px solid #222936`, `12px` medium text) for tags like `Resort`, `Backcountry`, `POW DAY`, `NEW PR`, or trail difficulty icons.
- **Powcast Snow Forecast Drawer:**
  - High-legibility 5-day multi-model snow bar strip (`ECMWF / GFS / NBM / SNOTEL`), pairing crisp white/cyan snow totals (`+14"`) with subtle frost-blue vertical bars and collapsible detail view.
- **Mobile Live Recording HUD (Glove-Friendly):**
  - Extra-large touch targets (minimum `56px–72px` height), giant centered live vertical & speed readouts legible in bright alpine glare, and high-contrast Pause/Finish controls.
- **Touch and Keyboard:**
  - On touch screens, buttons and inputs are at least `44px` tall (`btn`, `input`). Small filters and text links use the `tap` utility, which grows them on touch screens only.
  - Every control shows the same accent focus ring. Don't remove it with `outline-none`.
  - One filled (accent) button per screen section; everything next to it is a ghost button.
  - Pages inside a tab, and ways to rank a list, use underlined tabs. Filters use the bordered segment.
  - Ask before deleting anything that can't be restored.

---

## 5. Layout Principles

- **Web Shell:** Sticky top bar with logo, five tabs (`Feed`, `Mountains`, `Leaderboard`, `Crew`, `My stats`), `Upload`, and an avatar menu for everything about your account. No "More" menu: a feature lives under the tab it belongs to.
- **Mobile Navigation:** The same five tabs along the bottom (`Leaderboard` reads `Ranks`), with safe-area padding.
- **Breathing Room & Rhythm:** Use an `8px` base grid (`16px` mobile screen margins, `20px–24px` card padding, `16px–24px` vertical section gaps). Break up dense lists with featured hero cards, visual dividers, and bento-style stat grids rather than uniform tables.
- **Information Density:** Scannable in under 2 seconds — every screen should have **one unmistakable focal number or visual** (e.g., today's vert, the 3D mountain, or the #1 crew leader) supported by calm secondary metadata.

---

## 6. Design Exploration Guidelines (For Stitch)

- **Push visual craft forward:** Add atmospheric depth (subtle topographic contour line textures at 3–5% opacity, soft radial sky glows behind hero stats, crisp bento stat cards, bold editorial typography pairings, and photo-forward ski-day cards) so the app feels exciting and bespoke—not a generic admin dashboard.
- **Preserve core identity:** Keep the dark nocturnal telemetry theme (`#090B10` base), Glacier Ice (`#5CC8FF`) + Alpenglow Coral (`#FF7A59`) + Summit Emerald (`#34D399`) accents, monospaced tabular numbers, and instant ski-stat clarity.
- **Key Screens to Reimagine First:**
  1. **Home Feed (Mobile & Desktop)** — Social ski-day cards with photos, 1-line captions, elevation sparklines/3D previews, and quick reactions.
  2. **Ski Day Detail + 3D Replay Overlay** — Floating glass telemetry HUD, run timeline, photo gallery, and 1-tap share card.
  3. **Crew Leaderboard & Profile Stats** — Podium hierarchy, season vertical progress bar, resort conquest badges, and ski-day log.
  4. **Mountain Hub + Powcast Drawer** — 3D mountain hero, 5-day snow forecast bars, and crew activity at that resort.
