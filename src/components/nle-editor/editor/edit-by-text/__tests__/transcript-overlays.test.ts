import { describe, expect, it } from "vitest";
import type { EditorState, TrackType } from "../../state/types";
import { deleteItems } from "../../state/actions/delete-items";
import { excludeTimelineRanges } from "../transcript-edit";
import { trimRoundingOverlaps } from "../../utils/trim-rounding-overlaps";
import { makeState, makeVideoItem } from "./fixtures";

// A cut inside one A-roll clip must keep overlay items (captions, title cards) on
// their own tracks: items spanning the cut shrink by it, later items move left by it,
// and nothing ends up overlapping on a track. Without this, cutting one word could
// move caption pages onto the title card's track.

const overlay = (id: string, from: number, durationInFrames: number) =>
  ({
    id,
    type: "captions",
    from,
    durationInFrames,
  }) as unknown as EditorState["undoableState"]["items"][string];

const withOverlayTracks = (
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
      // Overlays above, A-roll last, as in the editor.
      tracks: [...extra, ...state.undoableState.tracks],
      items,
    },
  };
};

const trackOf = (state: EditorState, itemId: string) =>
  state.undoableState.tracks.find((t) => t.items.includes(itemId))?.id;

const span = (state: EditorState, id: string) => {
  const it = state.undoableState.items[id];
  return [it.from, it.from + it.durationInFrames];
};

const overlapsOnAnyTrack = (state: EditorState) =>
  state.undoableState.tracks.some((t) => {
    const spans = t.items
      .map((id) => state.undoableState.items[id])
      .filter(Boolean)
      .map((i) => [i.from, i.from + i.durationInFrames])
      .sort((a, b) => a[0] - b[0]);
    return spans.some((s, i) => i > 0 && s[0] < spans[i - 1][1]);
  });

describe("cutting a word keeps overlays on their tracks", () => {
  const build = () =>
    withOverlayTracks(
      makeState([
        makeVideoItem({
          id: "a",
          from: 0,
          durationInFrames: 300,
          videoStartFromInSeconds: 0,
        }),
      ]),
      [
        { id: "title", items: [["title", 0, 105]] },
        {
          id: "captions",
          items: [
            ["p1", 0, 60],
            ["p2", 60, 60], // the cut word sits inside this page
            ["p3", 120, 60],
            ["p4", 180, 120],
          ],
        },
      ],
    );

  it("shrinks the page that spans the cut and moves later pages left", () => {
    const next = excludeTimelineRanges(build(), [
      { itemId: "a", startFrame: 90, endFrame: 110 },
    ]);

    expect(overlapsOnAnyTrack(next)).toBe(false);
    for (const id of ["p1", "p2", "p3", "p4"])
      expect(trackOf(next, id)).toBe("captions");
    expect(trackOf(next, "title")).toBe("title");

    expect(span(next, "p1")).toEqual([0, 60]);
    expect(span(next, "p2")).toEqual([60, 100]); // 60 frames less the 20 cut
    expect(span(next, "p3")).toEqual([100, 160]);
    expect(span(next, "p4")).toEqual([160, 280]);
    expect(span(next, "title")).toEqual([0, 90]); // ended inside the cut
  });
});

// The same shared path runs when Delete removes a middle A-roll clip in the editor.
describe("deleting a middle A-roll clip keeps straddling overlays on their track", () => {
  it("shrinks the overlay by the deleted clip and keeps the next one beside it", () => {
    const state = withOverlayTracks(
      makeState([
        makeVideoItem({
          id: "a1",
          from: 0,
          durationInFrames: 90,
          videoStartFromInSeconds: 0,
        }),
        makeVideoItem({
          id: "a2",
          from: 90,
          durationInFrames: 30,
          videoStartFromInSeconds: 3,
        }),
        makeVideoItem({
          id: "a3",
          from: 120,
          durationInFrames: 90,
          videoStartFromInSeconds: 4,
        }),
      ]),
      [
        {
          id: "captions",
          items: [
            ["p1", 60, 90], // straddles a2
            ["p2", 150, 60],
          ],
        },
      ],
    );

    const next = deleteItems(state, ["a2"]);

    expect(overlapsOnAnyTrack(next)).toBe(false);
    expect(trackOf(next, "p1")).toBe("captions");
    expect(trackOf(next, "p2")).toBe("captions");
    expect(span(next, "p1")).toEqual([60, 120]);
    expect(span(next, "p2")).toEqual([120, 180]);
  });
});

// Caption pages written by a tool can overlap the next page by one frame
// (rounding). Any ripple re-deals overlays, so those pages jumped to the title
// track, far from the cut. Loading the timeline trims the rounding overlaps first.
describe("one-frame caption overlaps from rounding", () => {
  const build = () =>
    withOverlayTracks(
      makeState([
        makeVideoItem({
          id: "a",
          from: 0,
          durationInFrames: 300,
          videoStartFromInSeconds: 0,
        }),
      ]),
      [
        { id: "title", items: [["title", 0, 105]] },
        {
          id: "captions",
          items: [
            ["p1", 0, 60],
            ["p2", 180, 61], // runs one frame into p3
            ["p3", 240, 60],
          ],
        },
      ],
    );
  const cutNearStart = [{ itemId: "a", startFrame: 20, endFrame: 26 }];

  it("bumps the overlapping page to another track when left alone", () => {
    const next = excludeTimelineRanges(build(), cutNearStart);
    expect(
      trackOf(next, "p2") === "captions" && trackOf(next, "p3") === "captions",
    ).toBe(false);
  });

  it("keeps every page on the captions track once loading trims the overlap", () => {
    const loaded = build();
    const trimmed = {
      ...loaded,
      undoableState: trimRoundingOverlaps(loaded.undoableState),
    };
    expect(span(trimmed, "p2")).toEqual([180, 240]);

    const next = excludeTimelineRanges(trimmed, cutNearStart);
    expect(overlapsOnAnyTrack(next)).toBe(false);
    for (const id of ["p1", "p2", "p3"])
      expect(trackOf(next, id)).toBe("captions");
  });

  it("leaves real overlaps and audio tracks alone", () => {
    const state = build().undoableState;
    const wide = {
      ...state,
      items: {
        ...state.items,
        p2: { ...state.items.p2, durationInFrames: 70 }, // 10-frame overlap
      },
    };
    expect(trimRoundingOverlaps(wide)).toBe(wide);
  });
});
