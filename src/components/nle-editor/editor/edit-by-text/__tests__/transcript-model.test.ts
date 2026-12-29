import { describe, expect, it } from "vitest";
import type { Caption } from "@remotion/captions";
import type { VideoItem } from "../../items/video/video-item-type";
import {
  buildTranscript,
  foldSpeechGaps,
  itemSourceWindowMs,
  sourceMsToTimelineFrame,
  wordOverlapsWindow,
  type TranscriptClip,
} from "../transcript-model";

const FPS = 30;

/** A source-transcript word. */
const w = (text: string, startMs: number, endMs: number): Caption => ({
  text,
  startMs,
  endMs,
  timestampMs: null,
  confidence: null,
});

/** A fully-formed VideoItem with only the fields under test overridden. */
const makeVideoItem = (
  o: Pick<VideoItem, "id" | "from" | "durationInFrames"> & {
    videoStartFromInSeconds: number;
    assetId?: string;
  },
): VideoItem => ({
  type: "video",
  id: o.id,
  from: o.from,
  durationInFrames: o.durationInFrames,
  videoStartFromInSeconds: o.videoStartFromInSeconds,
  assetId: o.assetId ?? "asset-1",
  cropLeft: 0,
  cropTop: 0,
  cropRight: 0,
  cropBottom: 0,
  top: 0,
  left: 0,
  width: 1080,
  height: 1920,
  opacity: 1,
  isDraggingInTimeline: false,
  borderRadius: 0,
  rotation: 0,
  decibelAdjustment: 0,
  playbackRate: 1,
  audioFadeInDurationInSeconds: 0,
  audioFadeOutDurationInSeconds: 0,
  fadeInDurationInSeconds: 0,
  fadeOutDurationInSeconds: 0,
  keepAspectRatio: true,
});

describe("sourceMsToTimelineFrame", () => {
  it("maps source ms to a timeline frame (from + (ms/1000 - startSec) * fps)", () => {
    const item = makeVideoItem({
      id: "v",
      from: 30,
      durationInFrames: 300,
      videoStartFromInSeconds: 1,
    });
    // 30 + (2000/1000 - 1) * 30 = 60
    expect(sourceMsToTimelineFrame(2000, item, FPS)).toBe(60);
  });

  it("clamps to the clip's own frame range", () => {
    const item = makeVideoItem({
      id: "v",
      from: 60,
      durationInFrames: 60, // frames [60, 120]
      videoStartFromInSeconds: 3,
    });
    expect(sourceMsToTimelineFrame(0, item, FPS)).toBe(60); // way before → clamp low
    expect(sourceMsToTimelineFrame(99999, item, FPS)).toBe(120); // after → clamp high
  });
});

describe("wordOverlapsWindow / itemSourceWindowMs", () => {
  const item = makeVideoItem({
    id: "v",
    from: 0,
    durationInFrames: 60, // 2s window
    videoStartFromInSeconds: 0,
  });
  const win = itemSourceWindowMs(item, FPS);

  it("computes the source window in ms", () => {
    expect(win).toEqual({ startMs: 0, endMs: 2000 });
  });

  it("counts a word that overlaps the window (not only strict containment)", () => {
    expect(wordOverlapsWindow(w("hi", 1500, 2500), win)).toBe(true); // straddles end
  });

  it("excludes a word that only touches the boundary", () => {
    expect(wordOverlapsWindow(w("x", 2000, 3000), win)).toBe(false);
  });
});

describe("buildTranscript", () => {
  it("returns all words in order, all included, for a single fully-kept clip", () => {
    const caps = [w("a", 0, 1000), w("b", 1000, 2000), w("c", 2000, 3000)];
    const clips: TranscriptClip[] = [
      {
        item: makeVideoItem({
          id: "clip",
          from: 0,
          durationInFrames: 90, // 3s
          videoStartFromInSeconds: 0,
        }),
        assetKey: "rec__1",
        fullCaptions: caps,
      },
    ];

    const t = buildTranscript(clips, FPS);
    expect(t.map((x) => x.text)).toEqual(["a", "b", "c"]);
    expect(t.map((x) => x.index)).toEqual([0, 1, 2]);
    expect(t.every((x) => x.included)).toBe(true);
    expect(t.every((x) => x.itemId === "clip")).toBe(true);
    expect(t[1].timelineFromFrame).toBe(30); // "b" starts at 1000ms → frame 30
  });

  it("marks agent-cut words (source gap between kept takes) as excluded, restorable", () => {
    // One recording, 5 one-second words. Timeline keeps [0,2s) and [3s,5s);
    // the middle word (2-3s) was cut.
    const caps = [
      w("keep1", 0, 1000),
      w("keep2", 1000, 2000),
      w("CUT", 2000, 3000),
      w("keep3", 3000, 4000),
      w("keep4", 4000, 5000),
    ];
    const clips: TranscriptClip[] = [
      {
        item: makeVideoItem({
          id: "take-a",
          from: 0,
          durationInFrames: 60, // shows source [0,2000)
          videoStartFromInSeconds: 0,
        }),
        assetKey: "rec__1",
        fullCaptions: caps,
      },
      {
        item: makeVideoItem({
          id: "take-b",
          from: 60,
          durationInFrames: 60, // shows source [3000,5000)
          videoStartFromInSeconds: 3,
        }),
        assetKey: "rec__1",
        fullCaptions: caps,
      },
    ];

    const t = buildTranscript(clips, FPS);
    expect(t.map((x) => [x.text, x.included])).toEqual([
      ["keep1", true],
      ["keep2", true],
      ["CUT", false],
      ["keep3", true],
      ["keep4", true],
    ]);

    const cut = t.find((x) => x.text === "CUT")!;
    expect(cut.itemId).toBeNull();
    expect(cut.timelineFromFrame).toBeNull();
    // full transcript never loses the word — it's still there to restore
    expect(cut.sourceStartMs).toBe(2000);

    const keep3 = t.find((x) => x.text === "keep3")!;
    expect(keep3.itemId).toBe("take-b");
    expect(keep3.timelineFromFrame).toBe(60); // 60 + (3-3)*30
  });

  it("interleaves words by TIMELINE order, not by source file (A, B, A)", () => {
    // Asset A is cut into two runs with asset B spliced into the middle:
    //   timeline: A[0,1s) @ frames 0-30, B[0,1s) @ 30-60, A[2,3s) @ 60-90.
    // The transcript must read A-first, B-middle, A-last — not all of A then B.
    const capsA = [w("a-early", 0, 1000), w("a-late", 2000, 3000)];
    const capsB = [w("b-mid", 0, 1000)];
    const clips: TranscriptClip[] = [
      {
        item: makeVideoItem({
          id: "a1",
          from: 0,
          durationInFrames: 30,
          videoStartFromInSeconds: 0,
          assetId: "A",
        }),
        assetKey: "a__1",
        fullCaptions: capsA,
      },
      {
        item: makeVideoItem({
          id: "b1",
          from: 30,
          durationInFrames: 30,
          videoStartFromInSeconds: 0,
          assetId: "B",
        }),
        assetKey: "b__1",
        fullCaptions: capsB,
      },
      {
        item: makeVideoItem({
          id: "a2",
          from: 60,
          durationInFrames: 30,
          videoStartFromInSeconds: 2,
          assetId: "A",
        }),
        assetKey: "a__1",
        fullCaptions: capsA,
      },
    ];

    const t = buildTranscript(clips, FPS);
    expect(t.map((x) => x.text)).toEqual(["a-early", "b-mid", "a-late"]);
    expect(t.map((x) => x.assetKey)).toEqual(["a__1", "b__1", "a__1"]);
  });

  it("orders multiple assets by earliest timeline position, indices continuous", () => {
    const capsA = [w("a1", 0, 1000)];
    const capsB = [w("b1", 0, 1000)];
    // asset B sits later on the timeline than asset A
    const clips: TranscriptClip[] = [
      {
        item: makeVideoItem({
          id: "b",
          from: 30,
          durationInFrames: 30,
          videoStartFromInSeconds: 0,
          assetId: "B",
        }),
        assetKey: "b__1",
        fullCaptions: capsB,
      },
      {
        item: makeVideoItem({
          id: "a",
          from: 0,
          durationInFrames: 30,
          videoStartFromInSeconds: 0,
          assetId: "A",
        }),
        assetKey: "a__1",
        fullCaptions: capsA,
      },
    ];

    const t = buildTranscript(clips, FPS);
    expect(t.map((x) => x.text)).toEqual(["a1", "b1"]); // A before B by timeline `from`
    expect(t.map((x) => x.index)).toEqual([0, 1]);
    expect(t.map((x) => x.assetKey)).toEqual(["a__1", "b__1"]);
  });

  it("tags each word with the speaker whose segment contains its start", () => {
    const caps = [w("a", 0, 1000), w("b", 1000, 2000), w("c", 2000, 3000)];
    const clip = makeVideoItem({
      id: "c",
      from: 0,
      durationInFrames: 90,
      videoStartFromInSeconds: 0,
    });
    const clips: TranscriptClip[] = [
      {
        item: clip,
        assetKey: "k",
        fullCaptions: caps,
        speakerSegments: [
          { startMs: 0, endMs: 1500, speaker: "spk_0" },
          { startMs: 1500, endMs: 3000, speaker: "spk_1" },
        ],
      },
    ];
    const t = buildTranscript(clips, FPS);
    expect(t.map((x) => x.speaker)).toEqual(["spk_0", "spk_0", "spk_1"]);
  });

  it("leaves speaker undefined when the clip has no diarization", () => {
    const clip = makeVideoItem({
      id: "c",
      from: 0,
      durationInFrames: 30,
      videoStartFromInSeconds: 0,
    });
    const t = buildTranscript(
      [{ item: clip, assetKey: "k", fullCaptions: [w("a", 0, 1000)] }],
      FPS,
    );
    expect(t[0].speaker).toBeUndefined();
  });
});

describe("foldSpeechGaps", () => {
  it("extends a word over a small (<= threshold) gap to the next word's start", () => {
    const folded = foldSpeechGaps([w("a", 0, 100), w("b", 400, 500)]); // 300ms gap
    expect(folded[0].endMs).toBe(400);
    expect(folded[1].endMs).toBe(500); // last word untouched
  });

  it("leaves a large (> threshold) gap alone — that is a real pause", () => {
    const folded = foldSpeechGaps([w("a", 0, 100), w("b", 800, 900)]); // 700ms gap
    expect(folded[0].endMs).toBe(100);
  });

  it("leaves overlaps (gap <= 0) untouched", () => {
    const folded = foldSpeechGaps([w("a", 0, 500), w("b", 400, 900)]);
    expect(folded[0].endMs).toBe(500);
  });

  it("does not touch the final word", () => {
    const folded = foldSpeechGaps([w("only", 0, 100)]);
    expect(folded[0].endMs).toBe(100);
  });
});

describe("buildTranscript folds mis-timed words (the 'Oh yeah' bug)", () => {
  // A fast interjection the ASR compressed into two ~10ms words, with the real
  // ~340ms of audio sitting in the gap after them, and a genuine 870ms pause
  // before them. One clip covers the whole source.
  const caps = [
    w("trip.", 580, 900),
    w("Oh", 1770, 1779), // 9ms
    w("yeah.", 1779, 1790), // 11ms
    w("Let's", 2130, 2319),
  ];
  const clip = makeVideoItem({
    id: "clip",
    from: 0,
    durationInFrames: 300, // 10s — covers all
    videoStartFromInSeconds: 0,
  });
  const wordsFor = () =>
    buildTranscript([{ item: clip, assetKey: "k", fullCaptions: caps }], FPS);

  it("folds the phantom 340ms gap into 'yeah' so the word owns its audio", () => {
    const yeah = wordsFor().find((x) => x.text === "yeah.")!;
    // 'yeah' now runs to 'Let's' start instead of stopping at its 11ms end...
    expect(yeah.sourceEndMs).toBe(2130);
    // ...giving it a real (non-zero) timeline span instead of a single frame.
    expect(yeah.timelineToFrame! - yeah.timelineFromFrame!).toBeGreaterThan(0);
  });

  it("preserves the genuine 870ms pause before 'Oh' (not folded)", () => {
    const trip = wordsFor().find((x) => x.text === "trip.")!;
    expect(trip.sourceEndMs).toBe(900); // unchanged — real pause survives
  });
});
