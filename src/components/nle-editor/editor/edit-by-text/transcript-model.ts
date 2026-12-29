import type { Caption } from "@remotion/captions";
import type { SpeakerSegment } from "../captioning/transcription-map-context";
import type { VideoItem } from "../items/video/video-item-type";
import type { AudioItem } from "../items/audio/audio-item-type";
import { getAssetStartInSeconds } from "../assets/utils";

/**
 * Edit-by-Text (Descript-style, non-destructive) — normalized transcript model.
 *
 * The full per-asset transcript is always the canvas; `included` is DERIVED from
 * what currently sits on the timeline (a word is included iff its source-media
 * time overlaps an on-timeline clip that uses its asset). The agent's cuts and
 * the user's cuts are therefore represented identically — both are just "absent
 * from the timeline".
 *
 * This module is pure (no React / no editor context) so it is unit-testable in
 * isolation. The hook layer resolves each a-roll item to its source captions and
 * feeds `TranscriptClip[]` in here.
 */

/** A single word in the full-video transcript. */
export interface TranscriptWord {
  /** Position in the FULL transcript order (continuous across assets). */
  index: number;
  text: string;
  /** Word timing in SOURCE-media milliseconds (from `Caption.startMs/endMs`). */
  sourceStartMs: number;
  sourceEndMs: number;
  /** `assetKeyFor(filename, size)` — which source asset this word belongs to. */
  assetKey: string;
  /** Owning timeline item when included; `null` when the word is cut out. */
  itemId: string | null;
  /** Is this word currently in the cut (on the timeline)? */
  included: boolean;
  /** Timeline position (frames) when included; `null` when excluded. */
  timelineFromFrame: number | null;
  timelineToFrame: number | null;
  /** Diarized speaker id (e.g. "spk_0"), when the transcript was diarized. */
  speaker?: string;
}

/**
 * One on-timeline a-roll clip plus the COMPLETE source transcript of its asset.
 * `fullCaptions` is the un-windowed word list (from `transcriptionMap`), i.e. it
 * includes words for source ranges that are currently cut out.
 */
export interface TranscriptClip {
  item: VideoItem | AudioItem;
  /** `assetKeyFor(asset.filename, asset.size)`. */
  assetKey: string;
  fullCaptions: Caption[];
  /** Optional diarization for this clip's asset (source-media ms). */
  speakerSegments?: SpeakerSegment[];
}

/**
 * Inter-word gaps at or below this (ms) are treated as WITHIN continuous speech,
 * not as a pause. ASR/diarization sometimes under-times a word — e.g. a fast
 * second-speaker interjection ("Oh yeah") transcribed as two ~10ms words — which
 * leaves the word's real audio sitting in the gap AFTER it. Without folding, that
 * speech reads as silence: it renders as a phantom pause and, worse, a pause-cut
 * would delete real audio. Folding extends the preceding word to cover the gap so
 * the word owns its audio; only LARGER gaps survive as removable pauses. This is
 * also the minimum gap the UI shows as a pause, so a non-folded gap is exactly a
 * shown pause (no dead zone between the two thresholds).
 */
export const SPEECH_GAP_MS = 500;

/**
 * Extend each word's `endMs` to the next word's `startMs` when the gap between
 * them is positive but ≤ `SPEECH_GAP_MS`, folding within-speech micro-gaps into
 * the word. Larger gaps (real pauses) and overlaps (gap ≤ 0) are left untouched.
 * Input must be sorted by `startMs`; a new array is returned.
 */
export const foldSpeechGaps = (sorted: Caption[]): Caption[] =>
  sorted.map((caption, i) => {
    const next = sorted[i + 1];
    if (!next) return caption;
    const gap = next.startMs - caption.endMs;
    return gap > 0 && gap <= SPEECH_GAP_MS
      ? { ...caption, endMs: next.startMs }
      : caption;
  });

/** The speaker whose segment contains `ms`, or undefined. */
export const speakerAt = (
  segments: SpeakerSegment[] | undefined,
  ms: number,
): string | undefined =>
  segments?.find((s) => ms >= s.startMs && ms < s.endMs)?.speaker;

/** The source-media time window (ms) a clip currently exposes on the timeline. */
export interface SourceWindowMs {
  startMs: number;
  endMs: number;
}

/** The source-media window a clip currently shows, in milliseconds. */
export const itemSourceWindowMs = (
  item: VideoItem | AudioItem,
  fps: number,
): SourceWindowMs => {
  const startSec = getAssetStartInSeconds(item) ?? 0;
  const endSec = startSec + item.durationInFrames / fps;
  return { startMs: startSec * 1000, endMs: endSec * 1000 };
};

/**
 * Overlap test — matches the caption pipeline (`caption-full-video.tsx`): a word
 * counts as visible if it OVERLAPS the window, not only if its start is inside
 * it. A word that begins a hair before the in-point is still being spoken into
 * the clip.
 */
export const wordOverlapsWindow = (
  word: Pick<Caption, "startMs" | "endMs">,
  win: SourceWindowMs,
): boolean => word.endMs > win.startMs && word.startMs < win.endMs;

/**
 * Is the word heard in this clip: more than a frame of it inside the window (half of it, for a word shorter than
 * two frames). A cut lands on whole frames, so the clip beside a cut word can still hold a sliver of it; any
 * overlap at all left that word reading as kept after it was cut.
 */
export const wordInWindow = (
  word: Pick<Caption, "startMs" | "endMs">,
  win: SourceWindowMs,
  fps: number,
): boolean =>
  Math.min(word.endMs, win.endMs) - Math.max(word.startMs, win.startMs) >
  Math.min(1000 / fps, (word.endMs - word.startMs) / 2);

const TAIL_MS = 200;
const HEAD_MS = 300;
const share = (a: number, b: number, win: SourceWindowMs) =>
  b <= a ? 0 : Math.max(0, Math.min(b, win.endMs) - Math.max(a, win.startMs)) / (b - a);

/**
 * The clip a word is heard in, or undefined when it is cut. Judged on the word's own span, not the folded one: a
 * clip that only reaches into the silence after a word doesn't hold it. Whisper pads a word with the pause beside
 * it, so the speech sits at one end: the clip must hold most of the word, its last 200 ms or its first 300 ms.
 * Two clips that both qualify: the one holding more of it.
 */
export const wordOwner = <T extends { win: SourceWindowMs }>(
  raw: Pick<Caption, "startMs" | "endMs">,
  folded: Pick<Caption, "startMs" | "endMs">,
  windows: T[],
  fps: number,
): T | undefined => {
  const span = raw.endMs - raw.startMs;
  if (span < 2000 / fps) return windows.find(({ win }) => wordInWindow(folded, win, fps));
  let best: T | undefined;
  let bestShare = 0;
  for (const w of windows) {
    const whole = share(raw.startMs, raw.endMs, w.win);
    const held =
      whole > 0.5 ||
      share(Math.max(raw.startMs, raw.endMs - TAIL_MS), raw.endMs, w.win) > 0.5 ||
      share(raw.startMs, Math.min(raw.endMs, raw.startMs + HEAD_MS), w.win) > 2 / 3;
    if (held && whole > bestShare) {
      best = w;
      bestShare = whole;
    }
  }
  return best;
};

/**
 * Map a source-media timestamp (ms) to a timeline frame for a given clip:
 *   frame = item.from + (sourceMs/1000 - assetStartSec) * fps
 * Clamped to the clip's own frame range so boundary-overlapping words can't
 * report a frame outside the clip.
 */
export const sourceMsToTimelineFrame = (
  sourceMs: number,
  item: VideoItem | AudioItem,
  fps: number,
): number => {
  const startSec = getAssetStartInSeconds(item) ?? 0;
  const raw = item.from + (sourceMs / 1000 - startSec) * fps;
  const clamped = Math.max(
    item.from,
    Math.min(item.from + item.durationInFrames, raw),
  );
  return Math.round(clamped);
};

/** A word before it's given a final transcript index (internal to buildTranscript). */
type ProtoWord = Omit<TranscriptWord, "index">;

/**
 * A kept (included) word plus the cut words that immediately precede it in its
 * recording. Cut words have no timeline position, so they "ride along" with the
 * next kept word in source order; the anchor's timeline frame orders the group.
 */
interface Unit {
  anchor: ProtoWord;
  anchorFrame: number;
  before: ProtoWord[];
  after: ProtoWord[];
}

/**
 * Build the full-video transcript with per-word inclusion derived from the
 * current timeline, ordered to match **A-roll / playback order**.
 *
 * Each recording's words are read in source order and split into "units" — a
 * kept word carrying the cut words just before it. Units are then ordered by
 * their kept word's timeline frame, so a clip cut into the middle of the video
 * (interleaved from another take/file) appears in its real playback position
 * rather than lumped with the rest of its source file.
 */
export const buildTranscript = (
  clips: TranscriptClip[],
  fps: number,
): TranscriptWord[] => {
  // Group clips by their source asset.
  const byAsset = new Map<
    string,
    {
      fullCaptions: Caption[];
      clips: (VideoItem | AudioItem)[];
      speakerSegments?: SpeakerSegment[];
    }
  >();
  for (const clip of clips) {
    const existing = byAsset.get(clip.assetKey);
    if (existing) {
      existing.clips.push(clip.item);
    } else {
      byAsset.set(clip.assetKey, {
        fullCaptions: clip.fullCaptions,
        clips: [clip.item],
        speakerSegments: clip.speakerSegments,
      });
    }
  }

  const units: Unit[] = [];

  for (const [
    assetKey,
    { fullCaptions, clips: assetClips, speakerSegments },
  ] of byAsset) {
    const windows = assetClips.map((item) => ({
      item,
      win: itemSourceWindowMs(item, fps),
    }));
    const rawSorted = [...fullCaptions].sort((a, b) => a.startMs - b.startMs);
    const sorted = foldSpeechGaps(rawSorted);

    let pending: ProtoWord[] = [];
    let last: Unit | null = null;
    for (const [ci, caption] of sorted.entries()) {
      const owner = wordOwner(rawSorted[ci], caption, windows, fps);
      const word: ProtoWord = {
        text: caption.text,
        sourceStartMs: caption.startMs,
        sourceEndMs: caption.endMs,
        assetKey,
        itemId: owner ? owner.item.id : null,
        included: owner != null,
        timelineFromFrame: owner
          ? sourceMsToTimelineFrame(caption.startMs, owner.item, fps)
          : null,
        timelineToFrame: owner
          ? sourceMsToTimelineFrame(caption.endMs, owner.item, fps)
          : null,
        speaker: speakerAt(speakerSegments, caption.startMs),
      };
      if (owner) {
        last = {
          anchor: word,
          anchorFrame: word.timelineFromFrame ?? 0,
          before: pending,
          after: [],
        };
        pending = [];
        units.push(last);
      } else {
        pending.push(word);
      }
    }
    // Trailing cut words (after the recording's last kept word) hang off it; if
    // the recording is fully cut it contributes nothing (its clip is gone).
    if (pending.length > 0 && last) last.after.push(...pending);
  }

  // Timeline order: sort by the kept anchor's frame (stable for equal frames).
  units.sort((a, b) => a.anchorFrame - b.anchorFrame);

  const words: TranscriptWord[] = [];
  let index = 0;
  const push = (w: ProtoWord) => words.push({ ...w, index: index++ });
  for (const unit of units) {
    for (const w of unit.before) push(w);
    push(unit.anchor);
    for (const w of unit.after) push(w);
  }

  return words;
};
