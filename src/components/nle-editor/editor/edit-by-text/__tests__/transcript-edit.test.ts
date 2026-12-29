import { describe, expect, it } from "vitest";
import type { TranscriptWord } from "../transcript-model";
import { wordRangeToTimelineCuts } from "../transcript-edit";

/** Build a TranscriptWord; `included` inferred from whether an itemId is given. */
const tw = (
  index: number,
  text: string,
  opts: {
    itemId?: string;
    from?: number;
    to?: number;
    sourceStartMs?: number;
  } = {},
): TranscriptWord => {
  const included = opts.itemId != null;
  return {
    index,
    text,
    sourceStartMs: opts.sourceStartMs ?? index * 1000,
    sourceEndMs: (opts.sourceStartMs ?? index * 1000) + 1000,
    assetKey: "rec__1",
    itemId: included ? opts.itemId! : null,
    included,
    timelineFromFrame: included ? (opts.from ?? 0) : null,
    timelineToFrame: included ? (opts.to ?? 0) : null,
  };
};

describe("wordRangeToTimelineCuts", () => {
  it("maps a selection within one clip to a single cut", () => {
    const words = [
      tw(0, "a", { itemId: "clip", from: 0, to: 30 }),
      tw(1, "b", { itemId: "clip", from: 30, to: 60 }),
      tw(2, "c", { itemId: "clip", from: 60, to: 90 }),
    ];
    expect(wordRangeToTimelineCuts(words, 1, 2)).toEqual([
      { itemId: "clip", startFrame: 30, endFrame: 90 },
    ]);
  });

  it("yields one cut per clip when the selection spans clips (sorted by start)", () => {
    const words = [
      tw(0, "a", { itemId: "clipA", from: 0, to: 30 }),
      tw(1, "b", { itemId: "clipA", from: 30, to: 60 }),
      tw(2, "c", { itemId: "clipB", from: 60, to: 90 }),
      tw(3, "d", { itemId: "clipB", from: 90, to: 120 }),
    ];
    expect(wordRangeToTimelineCuts(words, 1, 2)).toEqual([
      { itemId: "clipA", startFrame: 30, endFrame: 60 },
      { itemId: "clipB", startFrame: 60, endFrame: 90 },
    ]);
  });

  it("skips already-excluded words inside the range (select across a prior cut)", () => {
    const words = [
      tw(0, "keep1", { itemId: "clipA", from: 0, to: 30 }),
      tw(1, "CUT"), // already excluded — no timeline presence
      tw(2, "keep2", { itemId: "clipB", from: 30, to: 60 }),
    ];
    // Selecting 0..2 should only produce cuts for the two included words.
    expect(wordRangeToTimelineCuts(words, 0, 2)).toEqual([
      { itemId: "clipA", startFrame: 0, endFrame: 30 },
      { itemId: "clipB", startFrame: 30, endFrame: 60 },
    ]);
  });

  it("is order-insensitive in its endpoints", () => {
    const words = [
      tw(0, "a", { itemId: "clip", from: 0, to: 30 }),
      tw(1, "b", { itemId: "clip", from: 30, to: 60 }),
    ];
    expect(wordRangeToTimelineCuts(words, 1, 0)).toEqual(
      wordRangeToTimelineCuts(words, 0, 1),
    );
  });

  it("returns nothing when the selection is entirely already-excluded", () => {
    const words = [tw(0, "x"), tw(1, "y")];
    expect(wordRangeToTimelineCuts(words, 0, 1)).toEqual([]);
  });

  it("guarantees >=1 frame for a sub-frame word (else it can't be cut)", () => {
    // A ~9ms word rounds to a zero-length frame range; the cut must still be 1 frame.
    const words = [tw(0, "because", { itemId: "clip", from: 30, to: 30 })];
    expect(wordRangeToTimelineCuts(words, 0, 0)).toEqual([
      { itemId: "clip", startFrame: 30, endFrame: 31 },
    ]);
  });
});
