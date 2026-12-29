import { describe, expect, it } from "vitest";
import type { Caption } from "@remotion/captions";
import { buildTranscript } from "../transcript-model";
import { exclude, include } from "../transcript-edit";
import {
  FPS,
  assetKeyOf,
  clipsFromState,
  everyTrackItemExists,
  mainTrackDuration,
  mainTrackIds,
  mainTrackIsContiguous,
  makeState,
  makeVideoItem,
  w,
} from "./fixtures";

const CAPS: Caption[] = [
  w("a", 0, 1000),
  w("b", 1000, 2000),
  w("c", 2000, 3000),
  w("d", 3000, 4000),
  w("e", 4000, 5000),
];
const CAPS_MAP = new Map([[assetKeyOf("asset-1"), CAPS]]);

const wordSig = (state: ReturnType<typeof makeState>) =>
  buildTranscript(clipsFromState(state, CAPS_MAP), FPS).map((x) => [
    x.text,
    x.included,
    x.timelineFromFrame,
  ]);

describe("include (non-destructive restore → ripple-right)", () => {
  it("FLAGSHIP round-trip: exclude then include restores every word's timeline position", () => {
    const clip = makeVideoItem({
      id: "c",
      from: 0,
      durationInFrames: 150,
      videoStartFromInSeconds: 0,
    });
    const state = makeState([clip]);
    const before = wordSig(state); // a..e all included @ 0,30,60,90,120

    // Cut "b","c" ...
    const words0 = buildTranscript(clipsFromState(state, CAPS_MAP), FPS);
    const excluded = exclude(state, words0, 1, 2);
    expect(mainTrackDuration(excluded)).toBe(90);

    // ... then restore exactly what was cut.
    const wordsAfter = buildTranscript(clipsFromState(excluded, CAPS_MAP), FPS);
    const restored = include(excluded, wordsAfter, 1, 2);

    expect(wordSig(restored)).toEqual(before); // every word back, same frames
    expect(mainTrackDuration(restored)).toBe(150);
    expect(mainTrackIsContiguous(restored)).toBe(true);
    expect(everyTrackItemExists(restored)).toBe(true);
  });

  it("restores an agent-cut take sitting between two kept clips", () => {
    // take1 [0,2s) kept, take2 (2-3s) cut, take3 [3,5s) kept.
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
    const state = makeState([c1, c2]);
    const words = buildTranscript(clipsFromState(state, CAPS_MAP), FPS);

    // "c" (index 2, source 2-3s) is the cut take — restore it.
    const restored = include(state, words, 2, 2);

    expect(mainTrackDuration(state)).toBe(120);
    expect(mainTrackDuration(restored)).toBe(150); // grew by the 1s take
    expect(mainTrackIsContiguous(restored)).toBe(true);
    expect(everyTrackItemExists(restored)).toBe(true);
    // Every word — including the formerly-cut one — is now included.
    expect(wordSig(restored).every(([, included]) => included === true)).toBe(
      true,
    );
  });

  it("is a no-op when the selection is already fully included", () => {
    const clip = makeVideoItem({
      id: "c",
      from: 0,
      durationInFrames: 150,
      videoStartFromInSeconds: 0,
    });
    const state = makeState([clip]);
    const words = buildTranscript(clipsFromState(state, CAPS_MAP), FPS);

    const next = include(state, words, 0, 1); // "a","b" already included
    expect(mainTrackDuration(next)).toBe(mainTrackDuration(state));
    expect(mainTrackIds(next)).toEqual(mainTrackIds(state));
  });
});
