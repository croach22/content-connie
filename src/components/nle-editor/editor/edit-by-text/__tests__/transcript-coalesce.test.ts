import { describe, expect, it } from "vitest";
import type { Caption } from "@remotion/captions";
import type { VideoItem } from "../../items/video/video-item-type";
import { buildTranscript } from "../transcript-model";
import {
  coalesceMainTrack,
  exclude,
  include,
  restoreSilence,
} from "../transcript-edit";
import {
  FPS,
  assetKeyOf,
  clipsFromState,
  mainTrackDuration,
  mainTrackIds,
  makeState,
  makeVideoItem,
  w,
} from "./fixtures";

describe("coalesceMainTrack", () => {
  it("merges adjacent clips that are the same source AND source-contiguous", () => {
    const c1 = makeVideoItem({
      id: "c1",
      from: 0,
      durationInFrames: 30, // source [0,1s)
      videoStartFromInSeconds: 0,
    });
    const c2 = makeVideoItem({
      id: "c2",
      from: 30,
      durationInFrames: 60, // source [1,3s) — picks up exactly where c1 ended
      videoStartFromInSeconds: 1,
    });
    const merged = coalesceMainTrack(makeState([c1, c2]));

    expect(mainTrackIds(merged)).toHaveLength(1);
    const only = merged.undoableState.items[mainTrackIds(merged)[0]];
    expect([only.from, only.durationInFrames]).toEqual([0, 90]);
    expect(mainTrackDuration(merged)).toBe(90);
  });

  it("does NOT merge adjacent clips with a source gap (a real cut between them)", () => {
    const c1 = makeVideoItem({
      id: "c1",
      from: 0,
      durationInFrames: 30, // source [0,1s)
      videoStartFromInSeconds: 0,
    });
    const c2 = makeVideoItem({
      id: "c2",
      from: 30,
      durationInFrames: 30, // source [2,3s) — 1s of source was cut out
      videoStartFromInSeconds: 2,
    });
    const after = coalesceMainTrack(makeState([c1, c2]));
    expect(mainTrackIds(after)).toEqual(["c1", "c2"]); // untouched
  });

  it("is a no-op for a single clip", () => {
    const c = makeVideoItem({
      id: "c",
      from: 0,
      durationInFrames: 90,
      videoStartFromInSeconds: 0,
    });
    const state = makeState([c]);
    expect(coalesceMainTrack(state)).toBe(state); // same reference, nothing merged
  });

  it("collapses a cut→restore cycle back to a SINGLE clip (structural reversibility)", () => {
    const caps: Caption[] = [
      w("a", 0, 1000),
      w("b", 1000, 2000),
      w("c", 2000, 3000),
      w("d", 3000, 4000),
      w("e", 4000, 5000),
    ];
    const capsMap = new Map([[assetKeyOf("asset-1"), caps]]);
    const clip = makeVideoItem({
      id: "c",
      from: 0,
      durationInFrames: 150,
      videoStartFromInSeconds: 0,
    });
    const state = makeState([clip]);

    const words0 = buildTranscript(clipsFromState(state, capsMap), FPS);
    const excluded = exclude(state, words0, 1, 2); // fragments into 2 clips
    const wordsAfter = buildTranscript(clipsFromState(excluded, capsMap), FPS);
    const restored = include(excluded, wordsAfter, 1, 2); // 3 fragments
    const merged = coalesceMainTrack(restored);

    expect(mainTrackIds(merged)).toHaveLength(1); // back to one clip
    const only = merged.undoableState.items[
      mainTrackIds(merged)[0]
    ] as VideoItem;
    expect([
      only.from,
      only.durationInFrames,
      only.videoStartFromInSeconds,
    ]).toEqual([0, 150, 0]);
  });

  it("restoreSilence merges the two clips back into one continuous clip", () => {
    // Post-pause-cut state: one recording split into two clips with a 1s
    // (30-frame) source gap between them (the removed silence).
    const c1 = makeVideoItem({
      id: "c1",
      from: 0,
      durationInFrames: 30, // source [0,1s)
      videoStartFromInSeconds: 0,
    });
    const c2 = makeVideoItem({
      id: "c2",
      from: 30,
      durationInFrames: 30, // source [2,3s)
      videoStartFromInSeconds: 2,
    });
    const state = makeState([c1, c2]);

    const merged = restoreSilence(state, {
      leftItemId: "c1",
      rightItemId: "c2",
    });
    expect(mainTrackDuration(merged)).toBe(90); // grew by the 30-frame pause
    expect(mainTrackIds(merged)).toHaveLength(1); // merged, not a 3rd clip
    const only = merged.undoableState.items[
      mainTrackIds(merged)[0]
    ] as VideoItem;
    expect([
      only.from,
      only.durationInFrames,
      only.videoStartFromInSeconds,
    ]).toEqual([0, 90, 0]);
  });
});
