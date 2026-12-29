import {
  DEFAULT_COMPOSITION_HEIGHT,
  DEFAULT_COMPOSITION_WIDTH,
  DEFAULT_FPS,
} from "../constants";
import { ensureCanonicalTrackLayout } from "../tracks/track-kinds";
import { DEFAULT_LOOP } from "./loop-persistance";
import { DEFAULT_LINKAGE_ENABLED } from "./linkage-persistance";
import { DEFAULT_LINKED_SELECTION_ENABLED } from "./linked-selection-persistance";
import { DEFAULT_SNAPPING_ENABLED } from "./snapping-persistance";
import { DEFAULT_TIMELINE_HEIGHT } from "./timeline-height-persistance";
import { EditorState, TrackType, UndoableState } from "./types";

/**
 * Default tracks for a brand-new project: an A-Roll plus the three audio
 * track kinds (voiceover, sounds, music). Built via the canonical layout
 * helper so the order matches what hydration produces for legacy projects.
 */
const defaultInitialTracks: TrackType[] = ensureCanonicalTrackLayout([]);

const defaultInitialState: UndoableState = {
  tracks: defaultInitialTracks,
  fps: DEFAULT_FPS,
  compositionWidth: DEFAULT_COMPOSITION_WIDTH,
  compositionHeight: DEFAULT_COMPOSITION_HEIGHT,
  items: {},
  assets: {},
  deletedAssets: [],
};

export const getInitialState = (): EditorState => {
  return {
    selectedItems: [],
    itemSelectedForCrop: null,
    undoableState: defaultInitialState,
    textItemEditing: null,
    textItemHoverPreview: null,
    renderingTasks: [],
    captioningTasks: [],
    initialized: false,
    itemsBeingTrimmed: [],
    loop: DEFAULT_LOOP,
    assetStatus: {},
    timelineHeight: DEFAULT_TIMELINE_HEIGHT,
    isSnappingEnabled: DEFAULT_SNAPPING_ENABLED,
    isLinkedSelectionEnabled: DEFAULT_LINKED_SELECTION_ENABLED,
    isLinkageEnabled: DEFAULT_LINKAGE_ENABLED,
    activeSnapPoint: null,
  };
};
