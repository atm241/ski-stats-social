/** Where each built mountain is, for grouping the list. Dependency-free: the phone app imports it too. */
export const REGIONS = ["Colorado & New Mexico", "Utah", "California & Tahoe", "Northern Rockies", "Pacific Northwest & Alaska", "Western Canada", "East", "Elsewhere"] as const;
export type Region = (typeof REGIONS)[number];

const MOUNTAINS: Partial<Record<Region, string[]>> = {
  "Colorado & New Mexico": [
    "a-basin",
    "aspen-highlands",
    "aspen-mountain",
    "beaver-creek",
    "breckenridge",
    "copper",
    "crested-butte",
    "keystone",
    "snowmass",
    "steamboat",
    "taos",
    "telluride",
    "vail",
    "winter-park",
  ],
  Utah: ["brighton-solitude", "deer-valley", "park-city", "snowbasin", "snowbird-alta"],
  "California & Tahoe": ["big-bear", "heavenly", "kirkwood", "mammoth", "northstar", "palisades-tahoe"],
  "Northern Rockies": ["big-sky", "jackson-hole", "schweitzer", "sun-valley"],
  "Pacific Northwest & Alaska": ["alyeska", "crystal-mountain", "mt-bachelor", "stevens-pass"],
  "Western Canada": ["fernie", "kicking-horse", "lake-louise", "panorama", "red-mountain", "revelstoke", "sun-peaks", "sunshine-village", "whistler-blackcomb"],
  East: ["blue-mountain", "killington", "loon", "mount-snow", "okemo", "snowshoe", "stowe", "stratton", "sugarbush", "sugarloaf", "sunday-river", "tremblant"],
};

const BY_SLUG = new Map(Object.entries(MOUNTAINS).flatMap(([region, slugs]) => slugs.map((s) => [s, region as Region] as const)));

/** "Elsewhere" until a newly built mountain is added above. */
export const regionOf = (slug: string): Region => BY_SLUG.get(slug) ?? "Elsewhere";
