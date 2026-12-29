import { AssetState, EditorStarterAsset } from "../assets/assets";
import { CaptioningTask } from "../captioning/caption-state";
import { EditorStarterItem } from "../items/item-type";
import { TextItemHoverPreview } from "../items/text/override-text-item-with-hover-preview";
import { ItemBeingTrimmed } from "../items/trim-indicator";
import { RenderingTask } from "../rendering/render-state";
import { SnapPoint } from "../timeline/utils/snap-points";

// The shape of the state is explained here:
// https://remotion.dev/docs/editor-starter/state-management

export type TrackKind = "a-roll" | "overlay" | "voiceover" | "sounds" | "music";

export type TrackType = {
  items: string[];
  id: string;
  hidden: boolean;
  muted: boolean;
  kind?: TrackKind;
  /** Connie: free description shown beside the V1/A1 name, e.g. "Music". */
  label?: string;
  /** Connie: row height in px set by dragging the header's bottom edge; unset = default. */
  height?: number;
};

type DeletedAsset = {
  remoteUrl: string | null;
  remoteFileKey: string | null;
  assetId: string;
  statusAtDeletion: AssetState;
};

// Undoable state: https://remotion.dev/docs/editor-starter/state-management#undoable-state
export type UndoableState = {
  tracks: TrackType[];
  assets: Record<string, EditorStarterAsset>;
  items: Record<string, EditorStarterItem>;
  fps: number;
  /** false = V1 holds gaps and nothing ripples; saved with the project because a V1 with gaps must stay that way. */
  magneticPrimary?: boolean;
  compositionWidth: number;
  compositionHeight: number;
  deletedAssets: DeletedAsset[];
  /** Connie: review comments pinned to a timeline frame. Never rendered or exported. */
  comments?: ReviewComment[];
};

export type ReviewComment = {
  id: string;
  frame: number;
  text: string;
  createdAt: string;
  resolved?: boolean;
  /** The V1 clip under the playhead when the comment was made, so a note survives later edits. */
  source?: { file: string; seconds: number };
  /** A note about the whole cut, not a moment: no pin, and `frame` means nothing. */
  general?: boolean;
  /** What was commented on in Director's transcript: the line's words, or "all of Question 1". */
  about?: string;
  /** The spot on the picture it's pinned to, as fractions of the frame from the top left. */
  point?: { x: number; y: number };
  /** Everything under that spot, topmost first, for the agent to work out which one is meant. */
  under?: { id: string; type: string; name: string }[];
  /** When it went to Claude in a Director round. Unset and unresolved means it's still a draft. */
  sentAt?: string;
};

export type EditorState = {
  undoableState: UndoableState;
  selectedItems: string[];
  textItemEditing: string | null;
  textItemHoverPreview: TextItemHoverPreview | null;
  itemSelectedForCrop: string | null;
  renderingTasks: RenderingTask[];
  captioningTasks: CaptioningTask[];
  initialized: boolean;
  itemsBeingTrimmed: ItemBeingTrimmed[];
  loop: boolean;
  timelineHeight: number;
  assetStatus: Record<string, AssetState>;
  isSnappingEnabled: boolean;
  isLinkedSelectionEnabled: boolean;
  /** Linkage: items on other tracks follow the main-track clip their start sits over. */
  isLinkageEnabled: boolean;
  activeSnapPoint: SnapPoint | null;
};
