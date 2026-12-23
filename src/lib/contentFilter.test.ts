import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LANGUAGE_ERROR, languageError } from "./contentFilter";
import type { MountainData } from "./mountain/types";

describe("languageError", () => {
  it("refuses slurs, also when disguised", () => {
    for (const t of ["you retard", "what a r3tard", "wh0re"]) expect(languageError(t), t).toBe(LANGUAGE_ERROR);
  });

  it("lets ordinary ski talk and mild swearing through", () => {
    const fine = ["Fuck yes, best pow day ever", "scraped off by noon, but the trees held up", "grape-sized hail on the drapes", "damn cold, froze my ass off", "Dick's Ditch then Cockaigne", null, undefined, ""];
    for (const t of fine) expect(languageError(t), String(t)).toBeNull();
  });

  it("never refuses a name that's on one of our maps", () => {
    const refused = readdirSync("public/mountains").filter((f) => f.endsWith(".json")).flatMap((f) => {
      const m = JSON.parse(readFileSync(`public/mountains/${f}`, "utf8")) as Partial<MountainData>;
      return [...(m.runs ?? []), ...(m.lifts ?? []), ...(m.peaks ?? [])].flatMap((x) => (languageError(x.name) ? [`${f}: ${x.name}`] : []));
    });
    expect(refused).toEqual([]);
  });
});
