import { describe, expect, it } from "vitest";
import type { TranscriptWord } from "../transcript-model";
import {
  bodySpineIndices,
  detectSnippets,
  type SnippetClip,
} from "../hook-snippets";

const clip = (
  id: string,
  from: number,
  sourceStartMs: number,
  sourceEndMs: number,
): SnippetClip => ({ id, from, sourceStartMs, sourceEndMs });

/** A transcript word at a source position (timeline fields irrelevant here). */
const word = (
  index: number,
  text: string,
  sourceStartMs: number,
  sourceEndMs: number,
): TranscriptWord => ({
  index,
  text,
  sourceStartMs,
  sourceEndMs,
  assetKey: "rec__1",
  itemId: "x",
  included: true,
  timelineFromFrame: 0,
  timelineToFrame: 0,
});

describe("bodySpineIndices", () => {
  it("returns all clips when the timeline is already in source order", () => {
    const clips = [
      clip("a", 0, 0, 1000),
      clip("b", 30, 1000, 2000),
      clip("c", 60, 2000, 3000),
    ];
    expect(bodySpineIndices(clips)).toEqual([0, 1, 2]);
  });

  it("drops the out-of-order front hook from the spine", () => {
    // Two hook clips (high source) sit before the ascending body.
    const clips = [
      clip("h1", 0, 50940, 52340),
      clip("h2", 42, 54465, 56932),
      clip("b1", 116, 7370, 20000),
      clip("b2", 300, 43000, 52333),
      clip("b3", 500, 54465, 59765),
    ];
    // Longest strictly-increasing-by-source run is the body b1,b2,b3 (idx 2,3,4).
    expect(bodySpineIndices(clips)).toEqual([2, 3, 4]);
  });
});

describe("detectSnippets", () => {
  it("finds no snippets for an in-order rough cut", () => {
    const clips = [clip("a", 0, 0, 1000), clip("b", 30, 1000, 2000)];
    const words = [word(0, "hi", 0, 1000), word(1, "there", 1000, 2000)];
    expect(detectSnippets(clips, words)).toEqual([]);
  });

  it("detects a front hook pulled from mid-recording (the 1236 shape)", () => {
    const clips = [
      clip("h1", 0, 50940, 52340),
      clip("h2", 42, 54465, 56932),
      clip("b1", 116, 7370, 20000),
      clip("b2", 300, 43000, 52333),
      clip("b3", 500, 54465, 59765),
    ];
    const words = [
      word(0, "Baby", 7370, 8000),
      word(1, "favorite", 49000, 49500),
      word(2, "Indonesia.", 49500, 50900), // source-neighbour BEFORE the hook
      word(3, "you", 51000, 51300), // inside the hook
      word(4, "cant", 51300, 51600),
      word(5, "wrong", 55000, 56000),
      word(6, "What", 57000, 57500), // source-neighbour AFTER the hook
      word(7, "bring", 57500, 58000),
    ];

    const snippets = detectSnippets(clips, words);
    expect(snippets).toHaveLength(1);
    const s = snippets[0];
    expect(s.clipIds).toEqual(["h1", "h2"]);
    expect(s.timelineFrom).toBe(0);
    // The card content is the words inside the pulled source range.
    expect(s.wordIndices).toEqual([3, 4, 5]);
    // Card anchors above the body (before the first spine clip's source).
    expect(s.anchorSourceMs).toBe(7370);
    // Greyed context = the source lines bracketing the pulled range.
    expect(s.contextBeforeIndex).toBe(2); // "Indonesia."
    expect(s.contextAfterIndex).toBe(6); // "What"
  });

  it("groups timeline-consecutive off-spine clips into one snippet", () => {
    // h1 & h2 are consecutive on the timeline → a single snippet, not two.
    const clips = [
      clip("h1", 0, 50000, 51000),
      clip("h2", 30, 52000, 53000),
      clip("b1", 60, 1000, 2000),
      clip("b2", 90, 3000, 4000),
    ];
    const words = [
      word(0, "a", 1000, 2000),
      word(1, "b", 3000, 4000),
      word(2, "hookword", 50500, 52500),
    ];
    const snippets = detectSnippets(clips, words);
    expect(snippets).toHaveLength(1);
    expect(snippets[0].clipIds).toEqual(["h1", "h2"]);
  });
});
