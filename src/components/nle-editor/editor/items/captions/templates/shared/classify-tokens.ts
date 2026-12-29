import type { EmphasisToken } from "../shared/caption-types";

export const NEUTRAL_WORDS = new Set([
  "the",
  "a",
  "an",
  "is",
  "are",
  "was",
  "were",
  "of",
  "in",
  "to",
  "for",
  "at",
  "on",
  "by",
  "it",
  "if",
  "so",
  "as",
  "or",
  "and",
  "but",
  "nor",
  "yet",
  "that",
  "this",
  "with",
  "from",
  "into",
  "than",
]);

export const SYMBOLS = new Set(["&", "!", "?"]);

/**
 * Classify tokens for emphasis layout. Uses auto-promote logic:
 * - Symbols → primary + italic
 * - Neutral words (articles, prepositions) → neutral
 * - ALL-CAPS (>1 char) or 5+ chars → primary (power words)
 * - Everything else (short content words) → secondary + italic
 */
export function classifyTokens(tokens: EmphasisToken[]): EmphasisToken[] {
  return tokens.map((token) => {
    const lower = token.text.toLowerCase();

    if (SYMBOLS.has(token.text)) {
      return { ...token, tier: "primary", italic: true };
    }

    if (NEUTRAL_WORDS.has(lower)) {
      return { ...token, tier: "neutral", italic: false };
    }

    // Auto-promote: 5+ chars → primary (power words), rest → secondary
    // ALL-CAPS check handles user-edited captions where someone manually types
    // emphasis (e.g. "NEVER do this") — transcriptions won't produce all-caps
    const isAllCaps =
      token.text === token.text.toUpperCase() && token.text.length > 1;
    if (isAllCaps || token.text.length >= 5) {
      return { ...token, tier: "primary", italic: false };
    }

    return { ...token, tier: "secondary", italic: true };
  });
}
