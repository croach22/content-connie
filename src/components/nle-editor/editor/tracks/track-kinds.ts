/**
 * Typed-track helpers. Tracks have a `kind` field that classifies them as
 * either visual (a-roll, overlay) or audio (voiceover, sounds, music).
 *
 * Audio tracks live at the bottom of the timeline, in the canonical order
 * voiceover → sounds → music. The A-Roll is always exactly one row, magnetic,
 * positioned just above the audio block. Overlay tracks are dynamic visual
 * rows above A-Roll.
 *
 * Projects saved before the `kind` field was introduced have voiceover tracks
 * identified by a `voiceover-track` ID prefix. `migrateTrackKinds` tags those
 * on first load so the rest of the system can rely on `kind` directly.
 */

import type { TrackKind, TrackType } from "../state/types";
import { generateRandomId } from "../utils/generate-random-id";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const AUDIO_KINDS = ["voiceover", "sounds", "music"] as const;
export type AudioKind = (typeof AUDIO_KINDS)[number];

const audioTrackIdPrefix = (kind: AudioKind) => `audio-${kind}-track`;

/** Generate a fresh ID for a new audio track of the given kind. */
export const audioTrackId = (kind: AudioKind, suffix = generateRandomId()) =>
  `${audioTrackIdPrefix(kind)}-${suffix}`;

const newARollTrackId = () => `a-roll-track-${generateRandomId()}`;

// ---------------------------------------------------------------------------
// Predicates
// ---------------------------------------------------------------------------

export const isAudioKind = (k: TrackKind | undefined): k is AudioKind =>
  k === "voiceover" || k === "sounds" || k === "music";

/**
 * Returns the track's kind. Every track created by the current system has
 * `kind` set explicitly. Un-tagged tracks (shouldn't exist) default to
 * "overlay".
 */
export const trackKindOf = (track: TrackType): TrackKind => {
  return track.kind ?? "overlay";
};

export const isAudioTrack = (track: TrackType): boolean =>
  isAudioKind(trackKindOf(track));

export const isVisualTrack = (track: TrackType): boolean =>
  !isAudioTrack(track);

export const isARollTrack = (track: TrackType): boolean =>
  trackKindOf(track) === "a-roll";

export const isOverlayTrack = (track: TrackType): boolean =>
  trackKindOf(track) === "overlay";

export const isVoiceoverTrack = (track: TrackType): boolean =>
  trackKindOf(track) === "voiceover";

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

export const getAudioTracks = (tracks: TrackType[]): TrackType[] =>
  tracks.filter(isAudioTrack);

export const getOverlayTracks = (tracks: TrackType[]): TrackType[] =>
  tracks.filter(isOverlayTrack);

export const getAudioTracksOfKind = (
  tracks: TrackType[],
  kind: AudioKind,
): TrackType[] => tracks.filter((t) => trackKindOf(t) === kind);

export const getARollTrackIndex = (tracks: TrackType[]): number =>
  tracks.findIndex((t) => trackKindOf(t) === "a-roll");

export const findFirstTrackIndexOfKind = (
  tracks: TrackType[],
  kind: TrackKind,
): number => tracks.findIndex((t) => trackKindOf(t) === kind);

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

// Overlay rows are named by what's on them when it's all one kind, so two
// rows don't both read "Graphics"; a mixed or empty row keeps the generic name.
const OVERLAY_CONTENT_LABELS: Record<string, string> = {
  captions: "Captions",
  text: "Text",
  video: "B-roll",
  image: "Graphics",
  gif: "Graphics",
  solid: "Shapes",
};

// Connie: tracks are named by position, NLE style. V1 is the lowest video row.
export const numberedTrackName = (track: TrackType, tracks: TrackType[]): string => {
  if (isAudioTrack(track)) {
    return `A${tracks.filter(isAudioTrack).indexOf(track) + 1}`;
  }
  const visual = tracks.filter((t) => !isAudioTrack(t));
  return `V${visual.length - visual.indexOf(track)}`;
};

export const labelForTrack = (
  track: TrackType,
  items?: Record<string, ItemLike>,
  tracks?: TrackType[],
): string => {
  // Connie: the Premiere-style position (V1, A2) plus what the row holds, as
  // "V4 · Captions". A `label` in the project file is a note for the JSON and isn't drawn.
  if (tracks) return `${numberedTrackName(track, tracks)} · ${contentName(track, items, tracks)}`;
  return contentName(track, items);
};

type ItemLike = { type: string; assetId?: string };

// An audio row cut from the A-roll's own footage (asset "PeteV9-audio" under "PeteV9") is its voice.
const isARollSound = (track: TrackType, items: Record<string, ItemLike>, tracks: TrackType[]): boolean => {
  const sources = tracks.filter(isARollTrack).flatMap((t) => t.items.map((id) => items[id]?.assetId)).filter(Boolean) as string[];
  return track.items.length > 0 && track.items.every((id) => sources.some((a) => items[id]?.assetId?.startsWith(a)));
};

const contentName = (track: TrackType, items?: Record<string, ItemLike>, tracks?: TrackType[]): string => {
  if (items && tracks && isAudioTrack(track) && isARollSound(track, items, tracks)) return "Voice";
  if (items && trackKindOf(track) === "overlay" && track.items.length > 0) {
    const labels = new Set(
      track.items.map((id) => OVERLAY_CONTENT_LABELS[items[id]?.type ?? ""]),
    );
    const [only] = [...labels];
    if (labels.size === 1 && only) return only;
  }
  switch (trackKindOf(track)) {
    case "a-roll":
      return "A-roll";
    case "voiceover":
      return "Voice";
    case "sounds":
      return "Effects";
    case "music":
      return "Music";
    case "overlay":
      return "Graphics";
  }
};

// ---------------------------------------------------------------------------
// Audio track placement
// ---------------------------------------------------------------------------

const overlapsAny = (
  track: TrackType,
  items: Record<string, { from: number; durationInFrames: number }>,
  from: number,
  durationInFrames: number,
): boolean => {
  return track.items.some((itemId) => {
    const existing = items[itemId];
    if (!existing) return false;
    const existingEnd = existing.from + existing.durationInFrames;
    const newEnd = from + durationInFrames;
    return from < existingEnd && newEnd > existing.from;
  });
};

/**
 * Find an audio track of the given kind where the new clip won't overlap any
 * existing items. Mirrors the legacy `findAvailableVoiceoverTrack` semantics:
 * if every existing track of that kind has an overlap, append a fresh track
 * of the same kind directly after the last one and return its index.
 */
export const findAvailableAudioTrack = (
  tracks: TrackType[],
  items: Record<string, { from: number; durationInFrames: number }>,
  kind: AudioKind,
  from: number,
  durationInFrames: number,
): { tracks: TrackType[]; trackIndex: number } => {
  // Make sure at least one track of this kind exists.
  const ensured = ensureCanonicalTrackLayout(tracks);

  const matching = ensured
    .map((track, index) => ({ track, index }))
    // Connie: any A track will do; `kind` only names a new row.
    .filter(({ track }) => isAudioTrack(track));

  for (const { track, index } of matching) {
    if (!overlapsAny(track, items, from, durationInFrames)) {
      return { tracks: ensured, trackIndex: index };
    }
  }

  // Overflow: create a new track of the same kind right after the last one.
  const lastIdx = matching[matching.length - 1].index;
  const newTrack: TrackType = {
    id: audioTrackId(kind),
    items: [],
    hidden: false,
    muted: matching[0].track.muted,
    kind,
  };
  const next = [
    ...ensured.slice(0, lastIdx + 1),
    newTrack,
    ...ensured.slice(lastIdx + 1),
  ];
  return { tracks: next, trackIndex: lastIdx + 1 };
};

// ---------------------------------------------------------------------------
// Migration / canonical layout
// ---------------------------------------------------------------------------

/**
 * Tag tracks that don't have a `kind` field yet.
 *
 * Once `kind` is set, `ensureCanonicalTrackLayout` fills in any missing rows.
 */
export const migrateTrackKinds = (tracks: TrackType[]): TrackType[] => {
  if (tracks.length === 0) return tracks;
  if (tracks.every((t) => t.kind != null)) return tracks;

  const explicitARollIdx = tracks.findIndex((t) => t.kind === "a-roll");
  const explicitARollIsEmpty =
    explicitARollIdx !== -1 && tracks[explicitARollIdx].items.length === 0;

  let aRollCandidate = -1;
  const shouldPickNewARoll = explicitARollIdx === -1 || explicitARollIsEmpty;
  if (shouldPickNewARoll) {
    for (let i = tracks.length - 1; i >= 0; i--) {
      if (!tracks[i].kind && tracks[i].items.length > 0) {
        aRollCandidate = i;
        break;
      }
    }
    if (aRollCandidate === -1 && explicitARollIdx === -1) {
      for (let i = tracks.length - 1; i >= 0; i--) {
        if (!tracks[i].kind) {
          aRollCandidate = i;
          break;
        }
      }
    }
  }

  const demoteEmptyARollIdx =
    aRollCandidate !== -1 && explicitARollIsEmpty ? explicitARollIdx : -1;

  return tracks.map((track, idx) => {
    if (idx === demoteEmptyARollIdx) {
      return { ...track, kind: "overlay" };
    }
    if (track.kind) return track;
    const kind: TrackKind = idx === aRollCandidate ? "a-roll" : "overlay";
    return { ...track, kind };
  });
};

const makeEmptyTrack = (kind: TrackKind, id: string): TrackType => ({
  id,
  items: [],
  hidden: false,
  muted: false,
  kind,
});

/**
 * Ensure the tracks array contains:
 *   - exactly one a-roll track
 *   - at least one of each audio kind (voiceover/sounds/music)
 * and is ordered: [...overlays, a-roll, ...voiceovers, ...sounds, ...music].
 *
 * Existing tracks are preserved (with their items and IDs). Missing canonical
 * rows are appended as empty placeholders.
 */
export const ensureCanonicalTrackLayout = (
  tracks: TrackType[],
): TrackType[] => {
  // Group existing tracks by kind, preserving relative order within each
  // group. Tracks without a kind are run through inference first.
  const tagged = tracks.map((t) =>
    t.kind ? t : { ...t, kind: trackKindOf(t) },
  );

  const overlays: TrackType[] = [];
  let aRoll: TrackType | null = null;
  const voiceovers: TrackType[] = [];
  const sounds: TrackType[] = [];
  const music: TrackType[] = [];

  for (const t of tagged) {
    switch (t.kind) {
      case "overlay":
        overlays.push(t);
        break;
      case "a-roll":
        // If multiple a-roll tracks somehow exist (shouldn't), keep the first
        // and demote the rest to overlays so we don't lose their items.
        if (aRoll === null) aRoll = t;
        else overlays.push({ ...t, kind: "overlay" });
        break;
      case "voiceover":
        voiceovers.push(t);
        break;
      case "sounds":
        sounds.push(t);
        break;
      case "music":
        music.push(t);
        break;
      default:
        overlays.push({ ...t, kind: "overlay" });
        break;
    }
  }

  if (aRoll === null) {
    aRoll = makeEmptyTrack("a-roll", newARollTrackId());
  }

  // Connie: audio rows are generic A tracks, kept in their own order;
  // only one is guaranteed so there is always somewhere to drop sound.
  const audio = tagged.filter((t) => isAudioKind(t.kind));
  if (audio.length === 0) {
    audio.push(makeEmptyTrack("sounds", audioTrackId("sounds")));
  }
  void voiceovers;
  void sounds;
  void music;

  return [...overlays, aRoll, ...audio];
};

// ---------------------------------------------------------------------------
// Drop media kind detection
// ---------------------------------------------------------------------------

/**
 * Decide whether a dropped file is audio or visual. Used by the drop handler
 * to redirect drops to the right kind of track.
 *
 * Inputs are intentionally permissive: callers may not have all the metadata,
 * so any combination of MIME type, filename, or an explicit `mediaKind` hint
 * (from the media tab payload) is acceptable.
 */
export const inferDropMediaKind = ({
  mimeType,
  filename,
  mediaKindHint,
}: {
  mimeType?: string | null;
  filename?: string | null;
  mediaKindHint?: string | null;
}): "audio" | "visual" => {
  if (mediaKindHint === "audio") return "audio";
  if (mediaKindHint === "video" || mediaKindHint === "image") return "visual";

  const mt = (mimeType ?? "").toLowerCase();
  if (mt.startsWith("audio/")) return "audio";
  if (mt.startsWith("video/") || mt.startsWith("image/")) return "visual";

  const name = (filename ?? "").toLowerCase();
  const dot = name.lastIndexOf(".");
  if (dot >= 0) {
    const ext = name.slice(dot + 1);
    if (
      ext === "mp3" ||
      ext === "wav" ||
      ext === "m4a" ||
      ext === "ogg" ||
      ext === "oga" ||
      ext === "opus" ||
      ext === "flac" ||
      ext === "aac" ||
      ext === "weba"
    ) {
      return "audio";
    }
    // .webm is ambiguous (could be audio or video). Default to visual unless
    // we have a stronger hint above.
  }

  return "visual";
};
