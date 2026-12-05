export type StoryPinCategory = "powder" | "viewpoint" | "park" | "hazard" | "apres";

export const STORY_PIN_META: Record<StoryPinCategory, { label: string; color: string; hint: string }> = {
  powder: { label: "Powder stash", color: "#38bdf8", hint: "Secret trees, wind-loaded pocket, untouched turns" },
  viewpoint: { label: "Viewpoint", color: "#a78bfa", hint: "Alpenglow photo spot, summit vista, lunch bench" },
  park: { label: "Park / Side-hit", color: "#f472b6", hint: "Natural hip, wind lip, booter, or rail line" },
  hazard: { label: "Hazard", color: "#ef4444", hint: "Sharks, thin cover, cornice, or icy choke" },
  apres: { label: "Après / Lodge", color: "#fbbf24", hint: "Mid-mountain waffles, patio beers, warm-up hut" },
};
