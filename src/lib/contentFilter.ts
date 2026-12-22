import { DataSet, englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";

/**
 * Stops slurs and sexual or abusive words before they're posted. Ordinary swearing is fine here;
 * anything subtler is what reports are for.
 */

/** The parts of obscenity's English list we refuse. The rest is mild swearing or everyday words. */
const REFUSED = new Set(
  "abeed africoon arabush bestiality blowjob boonga chingchong chink cunt dildo fag gangbang handjob jizz kike negro nigger porn rape retard slut tranny twat whore".split(" "),
);

const matcher = new RegExpMatcher({
  ...new DataSet<{ originalWord: string }>()
    .addAll(englishDataset)
    .removePhrasesIf((p) => !REFUSED.has(p.metadata?.originalWord ?? ""))
    .build(),
  ...englishRecommendedTransformers,
});

export const LANGUAGE_ERROR = "That includes language we don't allow on Gapr. Please reword it.";

/** An error to show if any of these texts has a refused word, otherwise null. */
export function languageError(...texts: unknown[]): string | null {
  return texts.some((t) => typeof t === "string" && matcher.hasMatch(t)) ? LANGUAGE_ERROR : null;
}
