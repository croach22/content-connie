import { describe, expect, it } from "vitest";
import { buildTranscript, type TranscriptClip } from "../transcript-model";
import { exclude, excludeTimelineRanges } from "../transcript-edit";
import {
  FPS,
  everyTrackItemExists,
  mainTrackDuration,
  mainTrackIds,
  mainTrackIsContiguous,
  makeState,
  makeVideoAsset,
  makeVideoItem,
  w,
} from "./fixtures";

describe("exclude (non-destructive cut → ripple)", () => {
  it("removes an interior word range and closes the gap", () => {
    const clip = makeVideoItem({
      id: "c",
      from: 0,
      durationInFrames: 150, // 5s, whole recording kept
      videoStartFromInSeconds: 0,
    });
    const caps = [
      w("a", 0, 1000),
      w("b", 1000, 2000),
      w("c", 2000, 3000),
      w("d", 3000, 4000),
      w("e", 4000, 5000),
    ];
    const clips: TranscriptClip[] = [
      { item: clip, assetKey: "k", fullCaptions: caps },
    ];
    const words = buildTranscript(clips, FPS);
    const state = makeState([clip]);

    // Cut "b","c" → frames [30, 90] (duration 60).
    const next = exclude(state, words, 1, 2);

    expect(mainTrackDuration(state)).toBe(150);
    expect(mainTrackDuration(next)).toBe(90); // shrank by exactly 60
    expect(mainTrackIsContiguous(next)).toBe(true); // ripple closed the gap
    expect(everyTrackItemExists(next)).toBe(true); // getItemHeight guard
    expect(mainTrackIds(next)).toHaveLength(2);
  });

  it("deletes a whole clip when the selection covers all its words", () => {
    // One recording, two kept takes; middle word already cut out.
    const c1 = makeVideoItem({
      id: "c1",
      from: 0,
      durationInFrames: 60, // shows source [0,2s)
      videoStartFromInSeconds: 0,
    });
    const c2 = makeVideoItem({
      id: "c2",
      from: 60,
      durationInFrames: 60, // shows source [3,5s)
      videoStartFromInSeconds: 3,
    });
    const caps = [
      w("keep1", 0, 1000),
      w("keep2", 1000, 2000),
      w("gap", 2000, 3000),
      w("keep3", 3000, 4000),
      w("keep4", 4000, 5000),
    ];
    const clips: TranscriptClip[] = [
      { item: c1, assetKey: "k", fullCaptions: caps },
      { item: c2, assetKey: "k", fullCaptions: caps },
    ];
    const words = buildTranscript(clips, FPS);
    const state = makeState([c1, c2]);

    // keep3,keep4 are indices 3,4 and together span all of c2.
    const next = exclude(state, words, 3, 4);

    expect(mainTrackDuration(next)).toBe(60); // c2 gone
    expect(mainTrackIds(next)).toEqual(["c1"]);
    expect(mainTrackIsContiguous(next)).toBe(true);
    expect(everyTrackItemExists(next)).toBe(true);
  });

  it("applies multiple cuts across clips right-to-left without frame drift", () => {
    const a = makeVideoItem({
      id: "A",
      from: 0,
      durationInFrames: 90,
      videoStartFromInSeconds: 0,
      assetId: "A",
    });
    const b = makeVideoItem({
      id: "B",
      from: 90,
      durationInFrames: 90,
      videoStartFromInSeconds: 0,
      assetId: "B",
    });
    const capsA = [w("a0", 0, 1000), w("a1", 1000, 2000), w("a2", 2000, 3000)];
    const capsB = [w("b0", 0, 1000), w("b1", 1000, 2000), w("b2", 2000, 3000)];
    const clips: TranscriptClip[] = [
      { item: a, assetKey: "kA", fullCaptions: capsA },
      { item: b, assetKey: "kB", fullCaptions: capsB },
    ];
    const words = buildTranscript(clips, FPS);
    const state = makeState([a, b], [makeVideoAsset("A"), makeVideoAsset("B")]);

    // Select a1..b1 (indices 1..4): trailing [a1,a2] of A + leading [b0,b1] of B.
    const next = exclude(state, words, 1, 4);

    // Removed 60 frames from each clip → 180 - 120 = 60.
    expect(mainTrackDuration(state)).toBe(180);
    expect(mainTrackDuration(next)).toBe(60);
    expect(mainTrackIsContiguous(next)).toBe(true);
    expect(everyTrackItemExists(next)).toBe(true);
    expect(mainTrackIds(next)).toHaveLength(2); // one survivor from each clip
  });

  it("is a no-op when the selection is entirely already-excluded", () => {
    const c1 = makeVideoItem({
      id: "c1",
      from: 0,
      durationInFrames: 60,
      videoStartFromInSeconds: 0,
    });
    const c2 = makeVideoItem({
      id: "c2",
      from: 60,
      durationInFrames: 60,
      videoStartFromInSeconds: 3,
    });
    const caps = [
      w("keep1", 0, 1000),
      w("keep2", 1000, 2000),
      w("gap", 2000, 3000), // excluded
      w("keep3", 3000, 4000),
      w("keep4", 4000, 5000),
    ];
    const clips: TranscriptClip[] = [
      { item: c1, assetKey: "k", fullCaptions: caps },
      { item: c2, assetKey: "k", fullCaptions: caps },
    ];
    const words = buildTranscript(clips, FPS);
    const state = makeState([c1, c2]);

    const next = exclude(state, words, 2, 2); // only the already-cut "gap"
    expect(mainTrackDuration(next)).toBe(mainTrackDuration(state));
    expect(mainTrackIds(next)).toEqual(["c1", "c2"]);
  });
});

describe("excludeTimelineRanges (pause cut — remove a raw silence range)", () => {
  it("removes an interior frame range and ripples the gap closed", () => {
    const clip = makeVideoItem({
      id: "c",
      from: 0,
      durationInFrames: 150,
      videoStartFromInSeconds: 0,
    });
    // Cut a 30-frame (1s) silence from the middle of the clip.
    const next = excludeTimelineRanges(makeState([clip]), [
      { itemId: "c", startFrame: 60, endFrame: 90 },
    ]);
    expect(mainTrackDuration(next)).toBe(120); // 150 - 30
    expect(mainTrackIsContiguous(next)).toBe(true);
    expect(everyTrackItemExists(next)).toBe(true);
  });
});
