import { describe, expect, it } from "vitest";
import type { Caption } from "@remotion/captions";
import type { EditorState, TrackType } from "../../state/types";
import type { VideoItem } from "../../items/video/video-item-type";
import { assetKeyFor } from "../../../remotion/asset-key";
import { buildTranscript, type TranscriptClip } from "../transcript-model";
import { exclude, include } from "../transcript-edit";
import { FPS, assetKeyOf, makeState, makeVideoItem, w } from "./fixtures";

// Restoring a cut word must move B-roll and captions after it back right, the
// inverse of the cut that moved them left. Words a–e, one second each, 30fps.

const CAPS: Caption[] = [
  w("a", 0, 1000),
  w("b", 1000, 2000),
  w("c", 2000, 3000),
  w("d", 3000, 4000),
  w("e", 4000, 5000),
];
const CAPS_MAP = new Map([[assetKeyOf("asset-1"), CAPS]]);

const overlay = (id: string, from: number, durationInFrames: number) =>
  ({
    id,
    type: "captions",
    from,
    durationInFrames,
  }) as unknown as EditorState["undoableState"]["items"][string];

const withOverlays = (
  state: EditorState,
  tracks: { id: string; items: [string, number, number][] }[],
): EditorState => {
  const items = { ...state.undoableState.items };
  const extra: TrackType[] = tracks.map((t) => {
    for (const [id, from, dur] of t.items) items[id] = overlay(id, from, dur);
    return {
      id: t.id,
      kind: "overlay",
      hidden: false,
      muted: false,
      items: t.items.map(([id]) => id),
    };
  });
  return {
    ...state,
    undoableState: {
      ...state.undoableState,
      tracks: [...extra, ...state.undoableState.tracks],
      items,
    },
  };
};

const words = (state: EditorState) => {
  const main = state.undoableState.tracks.find((t) => t.kind === "a-roll")!;
  const clips: TranscriptClip[] = main.items.map((id) => {
    const item = state.undoableState.items[id] as VideoItem;
    const asset = state.undoableState.assets[item.assetId];
    const assetKey = assetKeyFor(asset.filename, asset.size);
    return { item, assetKey, fullCaptions: CAPS_MAP.get(assetKey) ?? [] };
  });
  return buildTranscript(clips, FPS);
};

const span = (state: EditorState, id: string) => {
  const it = state.undoableState.items[id];
  return [it.from, it.from + it.durationInFrames];
};

const OVERLAYS = [
  { id: "broll", items: [["brD", 90, 30]] as [string, number, number][] },
  {
    id: "captions",
    items: [
      ["pA", 0, 30],
      ["pDE", 90, 60],
    ] as [string, number, number][],
  },
];

describe("restoring a cut word moves overlays back", () => {
  it("single clip: cut b, restore b", () => {
    const state = withOverlays(
      makeState([
        makeVideoItem({
          id: "c",
          from: 0,
          durationInFrames: 150,
          videoStartFromInSeconds: 0,
        }),
      ]),
      OVERLAYS,
    );
    const cut = exclude(state, words(state), 1, 1);
    expect(span(cut, "brD")).toEqual([60, 90]);
    expect(span(cut, "pDE")).toEqual([60, 120]);

    const restored = include(cut, words(cut), 1, 1);
    expect(span(restored, "brD")).toEqual([90, 120]);
    expect(span(restored, "pDE")).toEqual([90, 150]);
    expect(span(restored, "pA")).toEqual([0, 30]);
    expect(words(restored).every((x) => x.included)).toBe(true);
  });

  it("agent cut: clips (a b | d e), restore c", () => {
    const state = withOverlays(
      makeState([
        makeVideoItem({
          id: "c1",
          from: 0,
          durationInFrames: 60,
          videoStartFromInSeconds: 0,
        }),
        makeVideoItem({
          id: "c2",
          from: 60,
          durationInFrames: 60,
          videoStartFromInSeconds: 3,
        }),
      ]),
      [
        { id: "broll", items: [["brD", 60, 30]] },
        {
          id: "captions",
          items: [
            ["pAB", 0, 60],
            ["pDE", 60, 60],
          ],
        },
      ],
    );
    const restored = include(state, words(state), 2, 2);
    expect(span(restored, "brD")).toEqual([90, 120]);
    expect(span(restored, "pDE")).toEqual([90, 150]);
    expect(span(restored, "pAB")).toEqual([0, 60]);
  });

  it("restore at the start (inserted clip) moves overlays too", () => {
    const state = withOverlays(
      makeState([
        makeVideoItem({
          id: "c",
          from: 0,
          durationInFrames: 120,
          videoStartFromInSeconds: 1,
        }),
      ]),
      [{ id: "captions", items: [["pB", 0, 30]] }],
    );
    const restored = include(state, words(state), 0, 0);
    expect(span(restored, "pB")).toEqual([30, 60]);
  });
});
