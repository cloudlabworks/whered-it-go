// Matching rules. Reads may guess; writes may not.
// Pure functions so they can be tested without a database.

const STOPWORDS = new Set([
  "a", "an", "the", "my", "our", "your", "his", "her", "their", "its",
  "of", "to", "for", "and", "some", "this", "that", "kids", "kid",
]);

/** Lowercase, drop punctuation and possessives, collapse spaces. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Very small singularizer: books -> book, boxes -> box, keys -> key. */
function singular(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 3 && /(xes|ches|shes|sses)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function tokens(text: string): string[] {
  const out = normalize(text)
    .split(" ")
    .filter((w) => w.length > 0 && !STOPWORDS.has(w))
    .map(singular);
  return [...new Set(out)];
}

export type Matchable = {
  name: string;
  place?: string;
  notes?: string;
};

export type Score = {
  /** Share of query words found in the item's own name, 0..1. */
  nameCover: number;
  /** Share of query words found only in place or notes, 0..1. */
  otherCover: number;
  score: number;
  matchedOn: "name" | "notes_or_place" | "none";
};

export function scoreItem(query: string, item: Matchable): Score {
  const q = tokens(query);
  if (q.length === 0) return { nameCover: 0, otherCover: 0, score: 0, matchedOn: "none" };
  const nameTokens = new Set(tokens(item.name));
  const otherTokens = new Set(tokens(`${item.place ?? ""} ${item.notes ?? ""}`));
  let inName = 0;
  let inOther = 0;
  for (const t of q) {
    if (nameTokens.has(t)) inName++;
    else if (otherTokens.has(t)) inOther++;
  }
  const nameCover = inName / q.length;
  const otherCover = inOther / q.length;
  // Penalize long names that only share one word with the query.
  const precision = nameTokens.size > 0 ? inName / nameTokens.size : 0;
  const score = nameCover * 0.8 + precision * 0.2 + otherCover * 0.3;
  const matchedOn = inName > 0 ? "name" : inOther > 0 ? "notes_or_place" : "none";
  return { nameCover, otherCover, score, matchedOn };
}

/** Write gate thresholds. */
export const NAME_COVER_FOR_WRITE = 0.6;
export const AMBIGUITY_RATIO = 0.8;

export type GateResult<T> =
  | { kind: "match"; item: T }
  | { kind: "none" }
  | { kind: "ambiguous"; candidates: T[] };

/**
 * Decide which single item a write may touch.
 * Only names count. A word in notes or place is never enough.
 */
export function gateForWrite<T extends Matchable>(query: string, items: T[]): GateResult<T> {
  const exact = items.filter((i) => normalize(i.name) === normalize(query));
  if (exact.length === 1) return { kind: "match", item: exact[0] };
  if (exact.length > 1) return { kind: "ambiguous", candidates: exact.slice(0, 3) };

  const hits = items
    .map((item) => ({ item, s: scoreItem(query, item) }))
    .filter((h) => h.s.nameCover >= NAME_COVER_FOR_WRITE)
    .sort((a, b) => b.s.score - a.s.score)
    .slice(0, 3);
  if (hits.length === 0) return { kind: "none" };
  if (hits.length > 1 && hits[1].s.score >= hits[0].s.score * AMBIGUITY_RATIO) {
    return { kind: "ambiguous", candidates: hits.map((h) => h.item) };
  }
  return { kind: "match", item: hits[0].item };
}
