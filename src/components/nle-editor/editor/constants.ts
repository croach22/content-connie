import { EditorStarterItem } from "./items/item-type";

export const MIN_TIMELINE_ZOOM = 0;
// Widest the timeline may get. Film strips and ruler ticks are not virtualized,
// so this bounds how many of them a long timeline draws at max zoom.
export const MAX_TIMELINE_WIDTH = 200_000;
// Width of one frame at max zoom, wide enough to grab a single-frame edit.
export const FRAME_WIDTH_AT_MAX_ZOOM = 8;

export const PLAYHEAD_WIDTH = 19;

// Make enough space for the playhead to be visible, and add some more padding so it is not glued to the left edge
export const TIMELINE_HORIZONTAL_PADDING = Math.ceil(PLAYHEAD_WIDTH / 2) + 5;
export const TIMELINE_TRACKS_TOP_PADDING = 8;

export const scrollbarStyle: React.CSSProperties = {
  scrollbarWidth: "thin",
  scrollbarColor:
    "var(--color-editor-starter-scrollbar-thumb) var(--color-editor-starter-scrollbar-track)",
};

export const ITEM_COLORS: Record<EditorStarterItem["type"], string> = {
  // Paper: pale grounds so thumbnails, waveforms and labels carry the colour.
  image: "#E4E4EC",
  gif: "#E4E4EC",
  text: "#E3DDFB",
  video: "#E3E4F6",
  solid: "#F0DDF5",
  audio: "#E7E8FB",
  captions: "#C0279E",
};

export const VOICEOVER_COLOR = "#991b1b"; // red-800
export const VOICEOVER_WAVEFORM_COLOR = "#fca5a5"; // red-300

export const DEFAULT_COMPOSITION_WIDTH = 1080;
export const DEFAULT_COMPOSITION_HEIGHT = 1920;
export const DEFAULT_FPS = 30;

export type AspectRatioKey = "9:16" | "1:1" | "16:9";

export const ASPECT_RATIO_PRESETS: Record<
  AspectRatioKey,
  { width: number; height: number; label: string }
> = {
  "9:16": { width: 1080, height: 1920, label: "9:16" },
  "1:1": { width: 1080, height: 1080, label: "1:1" },
  "16:9": { width: 1920, height: 1080, label: "16:9" },
};

export function detectAspectRatio(
  width: number,
  height: number,
): AspectRatioKey | null {
  for (const [key, preset] of Object.entries(ASPECT_RATIO_PRESETS)) {
    if (preset.width === width && preset.height === height) {
      return key as AspectRatioKey;
    }
  }
  return null;
}

export const SCROLL_EDGE_THRESHOLD = 200; // px from edge that activates auto-scroll
export const MAX_AUTOSCROLL_SPEED = 10;

export const MAX_FADE_DURATION_SECONDS = Infinity;

// Timeline snapping
// Default pixel threshold used when evaluating proximity to snap points.
export const DEFAULT_TIMELINE_SNAPPING_THRESHOLD_PIXELS = 5;
