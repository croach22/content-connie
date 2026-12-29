import { Trash2 } from "lucide-react";
import { useCallback } from "react";
import { EditorStarterAsset } from "../assets/assets";
import { EditorStarterItem } from "../items/item-type";
import { deleteClips } from "../state/actions/delete-clips";
import { EditorState } from "../state/types";
import { getMainTrackIndex } from "../utils/magnetic-timeline";
import {
  useAllItems,
  useAssets,
  useCurrentStateAsRef,
  useSelectedItems,
  useTracks,
  useWriteContext,
} from "../utils/use-context";

// Shown only while something is selected, and says what goes: "Delete “Reaction clip”".
// Same action as Backspace, so A-roll pieces still take their linked items with them.
export const itemLabel = (
  item: EditorStarterItem,
  assets: Record<string, EditorStarterAsset>,
  piece: number,
): string => {
  if (piece > 0) return `piece ${piece}`;
  if (item.type === "text")
    return `“${item.text.trim().slice(0, 24)}${item.text.trim().length > 24 ? "…" : ""}”`;
  if (item.type === "captions") return "the captions";
  if (item.type === "solid") return "the colour block";
  const file = item.assetId ? assets[item.assetId]?.filename : undefined;
  if (!file) return "the selected item";
  const stem = file
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return `“${stem.charAt(0).toUpperCase()}${stem.slice(1)}”`;
};

// What else goes with the selection, read from a dry run of the same delete: "with 1 graphic",
// or "and its sound" for a graphic's linked sound. A piece's own dialogue and captions go unsaid.
const withWhat = (state: EditorState | null, ids: string[]): string => {
  if (!state) return "";
  const before = state.undoableState.items;
  const after = deleteClips(state, ids).undoableState.items;
  const own = new Set(ids.map((id) => before[id]?.linkId).filter(Boolean));
  const gone = Object.keys(before)
    .filter((id) => !after[id] && !ids.includes(id))
    .map((id) => before[id]);
  const partner = gone.filter((x) => x.linkId && own.has(x.linkId));
  const followers = gone.filter((x) => !partner.includes(x));
  const graphics = followers.filter(
    (x) => x.type !== "audio" && x.type !== "captions",
  ).length;
  const sounds = followers.filter((x) => x.type === "audio").length;
  const parts = [
    graphics && `${graphics} ${graphics === 1 ? "graphic" : "graphics"}`,
    sounds && `${sounds} ${sounds === 1 ? "sound" : "sounds"}`,
  ].filter(Boolean);
  const mainIds = new Set(
    state.undoableState.tracks[getMainTrackIndex(state.undoableState.tracks)]
      ?.items ?? [],
  );
  const sound =
    partner.length === 1 &&
    partner[0].type === "audio" &&
    !ids.some((id) => mainIds.has(id))
      ? " and its sound"
      : "";
  return sound + (parts.length ? ` with ${parts.join(" and ")}` : "");
};

export function DeleteSelectedButton() {
  const { selectedItems } = useSelectedItems();
  const { items } = useAllItems();
  const { tracks } = useTracks();
  const { assets } = useAssets();
  const { setState } = useWriteContext();
  const stateRef = useCurrentStateAsRef();

  const onDelete = useCallback(() => {
    setState({
      update: (state) => deleteClips(state, selectedItems),
      commitToUndoStack: true,
    });
  }, [selectedItems, setState]);

  const chosen = selectedItems.filter((id) => items[id]);
  if (chosen.length === 0) return null;
  const main = tracks[getMainTrackIndex(tracks)]?.items ?? [];
  const ordered = [...main].sort(
    (a, b) => (items[a]?.from ?? 0) - (items[b]?.from ?? 0),
  );
  // A piece and its dialogue (or a graphic and its sound) are one thing to the person deleting them,
  // so sounds count only when nothing else is selected.
  const seen = chosen.filter((id) => items[id].type !== "audio");
  const counted = seen.length ? seen : chosen;
  const groups = new Map(counted.map((id) => [id, id]));
  const first = [...groups.values()][0];
  const name =
    groups.size > 1
      ? `${groups.size} items`
      : itemLabel(items[first], assets, ordered.indexOf(first) + 1);
  const label = name + withWhat(stateRef.current, chosen);

  return (
    <button
      type="button"
      onClick={onDelete}
      title="Delete (Backspace)"
      className="flex h-7 min-w-0 max-w-[300px] items-center gap-1.5 rounded-[var(--editor-control-radius)] px-2 text-[12px] text-ink-2 transition-colors hover:bg-black/[0.06] hover:text-ink"
    >
      <Trash2 className="size-3.5 shrink-0" />
      <span className="truncate">Delete {label}</span>
    </button>
  );
}
