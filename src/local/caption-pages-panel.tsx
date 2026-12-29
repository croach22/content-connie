// Pages view of the Captions tab: one row per caption page to
// fix typos, split/merge pages, add or delete one. Rows follow the playhead unless you're typing.
// Each CaptionsItem is one page; its text lives as per-word tokens on its caption asset.
import React from "react";
import { PlayerRef } from "@remotion/player";
import { Info, ListOrdered, Plus, Trash2 } from "lucide-react";
import {
  useAllItems,
  useAssetFromAssetId,
  useCurrentStateAsRef,
  useFps,
  useSelectedItems,
  useWriteContext,
} from "@/components/nle-editor/editor/utils/use-context";
import { useTimelinePosition } from "@/components/nle-editor/editor/utils/use-timeline-position";
import { CaptionsItem } from "@/components/nle-editor/editor/items/captions/captions-item-type";
import { CaptionAsset } from "@/components/nle-editor/editor/assets/assets";
import { deleteItems } from "@/components/nle-editor/editor/state/actions/delete-items";
import { addCaptionAsset } from "@/components/nle-editor/editor/state/actions/add-caption-asset";
import { addItemInSpace } from "@/components/nle-editor/editor/state/actions/add-item";
import { findSpaceForItem } from "@/components/nle-editor/editor/utils/find-space-for-item";
import { generateRandomId } from "@/components/nle-editor/editor/utils/generate-random-id";
import type { EditorState } from "@/components/nle-editor/editor/state/types";
import {
  mergeCaptionPages,
  splitCaptionPage,
  writePageAsset,
} from "@/components/nle-editor/editor/state/actions/caption-pages";
import {
  pageDisplayText,
  retokenizePage,
  seedPageCaptions,
  typedLineBreaks,
} from "./caption-page-edits";

// Apply a row's text to its page: new word tokens plus any Shift+Enter line breaks. A page
// with manual breaks is exactPage so the renderer draws exactly those lines.
const applyRowText = (
  state: EditorState,
  itemId: string,
  text: string,
  fps: number,
): EditorState => {
  const it = state.undoableState.items[itemId];
  if (!it || it.type !== "captions") return state;
  const asset = state.undoableState.assets[it.assetId];
  if (!asset || asset.type !== "caption") return state;
  const windowStartMs = it.captionStartInSeconds * 1000;
  const tokens = retokenizePage(
    asset.captions,
    text,
    windowStartMs,
    windowStartMs + (it.durationInFrames / fps) * 1000,
  );
  const lineBreaks = typedLineBreaks(text, tokens, it);
  const written = writePageAsset(state, it, tokens);
  return {
    ...written.state,
    undoableState: {
      ...written.state.undoableState,
      items: {
        ...written.state.undoableState.items,
        [it.id]: {
          ...it,
          assetId: written.assetId,
          lineBreaks,
          ...(lineBreaks ? { exactPage: true } : {}),
        },
      },
    },
  };
};

// The editable text for one page. On blur it rebuilds the page's tokens via retokenizePage.
const PageTextEditor: React.FC<{
  item: CaptionsItem;
  onSplit: (text: string, wordsBefore: number) => void;
  onMergeIntoPrevious: (text: string) => void;
  focusCaret: number | null;
  onFocused: () => void;
}> = ({ item, onSplit, onMergeIntoPrevious, focusCaret, onFocused }) => {
  const { setState, undo, redo } = useWriteContext();
  const { fps } = useFps();
  const captionAsset = useAssetFromAssetId(item.assetId) as CaptionAsset;
  const allCaptions = captionAsset.captions;

  // One textarea line per on-screen line; Shift+Enter adds a break.
  const multiLine = item.bodyMode !== "word" && item.bodyMode !== "single-line";
  const fullText = React.useMemo(
    () => pageDisplayText(allCaptions, item),
    [allCaptions, item],
  );

  const [editedText, setEditedText] = React.useState(fullText);
  const [focused, setFocused] = React.useState(false);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => setEditedText(fullText), [fullText]);

  React.useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height =
        textareaRef.current.scrollHeight + "px";
    }
  }, [editedText]);

  // Land the cursor where a split/merge left off; must wait for the new text, or the text
  // update pushes the caret to the end.
  React.useEffect(() => {
    if (focusCaret == null || !textareaRef.current) return;
    if (editedText !== fullText) return;
    const el = textareaRef.current;
    el.focus();
    const caret = Math.min(focusCaret, el.value.length);
    el.setSelectionRange(caret, caret);
    onFocused();
  }, [focusCaret, onFocused, editedText, fullText]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation();
    const el = e.currentTarget;
    const collapsed = el.selectionStart === el.selectionEnd;
    // Unsaved typing uses the field's own undo; otherwise the editor's, so a split or merge
    // made from this row undoes without leaving it.
    const mod = e.metaKey || e.ctrlKey;
    const isUndo = mod && e.key.toLowerCase() === "z" && !e.shiftKey;
    const isRedo =
      mod &&
      ((e.key.toLowerCase() === "z" && e.shiftKey) ||
        e.key.toLowerCase() === "y");
    if ((isUndo || isRedo) && editedText === fullText) {
      e.preventDefault();
      if (isUndo) undo();
      else redo();
      return;
    }
    if (e.key === "Enter") {
      // Shift+Enter: new line on a multi-line page. Plain Enter: split the page.
      if (e.shiftKey && multiLine) return;
      e.preventDefault();
      if (e.shiftKey || !collapsed) return;
      const before = editedText
        .slice(0, el.selectionStart)
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const words = editedText.trim().split(/\s+/).filter(Boolean);
      if (before.length === 0 || before.length >= words.length) return;
      // The textarea stays as the first half; set its text now so the blur doesn't write
      // the old full text back.
      setEditedText(editedText.slice(0, el.selectionStart).replace(/\s+$/, ""));
      onSplit(editedText, before.length);
    } else if (e.key === "Backspace" && collapsed && el.selectionStart === 0) {
      e.preventDefault();
      onMergeIntoPrevious(editedText);
    }
  };

  const onBlur = React.useCallback(() => {
    if (editedText.trim() === fullText) return; // no change
    if (!editedText.trim()) {
      setEditedText(fullText); // empty edit rejected: a page keeps its words
      return;
    }
    setState({
      commitToUndoStack: true,
      // The page may have just been merged away; applyRowText then no-ops.
      update: (state) => applyRowText(state, item.id, editedText, fps),
    });
  }, [editedText, fullText, item.id, fps, setState]);

  return (
    <>
      <textarea
        ref={textareaRef}
        className="block w-full resize-none overflow-hidden rounded-[3px] border border-transparent bg-transparent px-1.5 py-1 text-[13px] leading-snug text-ink placeholder-white/40 outline-none transition-colors hover:border-black/10 focus:border-black/25 focus:bg-editor-control"
        value={editedText}
        onChange={(e) => setEditedText(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          onBlur();
        }}
        onKeyDown={onKeyDown}
        rows={1}
        placeholder="Edit caption text..."
      />
      {/* The page/line keys, only on the row being edited. */}
      {focused && (
        <p className="px-1.5 pt-0.5 text-[10px] text-ink-3">
          <Kbd>Enter</Kbd> new page
          {multiLine && (
            <>
              {" · "}
              <Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> new line
            </>
          )}
        </p>
      )}
    </>
  );
};

const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="rounded-[3px] border border-black/10 bg-black/[0.04] px-1 font-sans text-[10px] text-ink-2">
    {children}
  </kbd>
);

// One line per page: the page number, then the words. Timing lives on the timeline.
const CaptionPageRow: React.FC<{
  item: CaptionsItem;
  index: number;
  isSelected: boolean;
  isActive: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onSplit: (text: string, wordsBefore: number) => void;
  onMergeIntoPrevious: (text: string) => void;
  focusCaret: number | null;
  onFocused: () => void;
  rowRef: (el: HTMLDivElement | null) => void;
}> = ({
  item,
  index,
  isSelected,
  isActive,
  onSelect,
  onDelete,
  onSplit,
  onMergeIntoPrevious,
  focusCaret,
  onFocused,
  rowRef,
}) => (
  <div
    ref={rowRef}
    onClick={onSelect}
    className={`group relative flex cursor-pointer items-start gap-2 rounded-[var(--editor-control-radius)] py-1 pl-2 pr-1 transition-colors ${
      isSelected
        ? "bg-black/[0.07]"
        : isActive
          ? "bg-black/[0.03]"
          : "hover:bg-black/[0.03]"
    }`}
  >
    {/* Playhead indicator: a left accent bar on the page currently on screen */}
    <span
      className={`absolute left-0 top-1 bottom-1 w-0.5 rounded-full transition-colors ${
        isActive ? "bg-editor-starter-accent" : "bg-transparent"
      }`}
    />
    <span
      className={`w-6 shrink-0 pt-[5px] text-right text-[11px] tabular-nums ${
        isActive ? "text-blue-600" : "text-ink-3"
      }`}
    >
      {index + 1}
    </span>
    <div className="min-w-0 flex-1">
      <PageTextEditor
        item={item}
        onSplit={onSplit}
        onMergeIntoPrevious={onMergeIntoPrevious}
        focusCaret={focusCaret}
        onFocused={onFocused}
      />
    </div>
    <button
      type="button"
      title="Delete page"
      onClick={(e) => {
        e.stopPropagation();
        onDelete();
      }}
      className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-[var(--editor-control-radius)] text-ink-3 opacity-0 transition-all hover:bg-black/[0.06] hover:text-red-600 focus:opacity-100 group-hover:opacity-100"
    >
      <Trash2 className="size-3.5" />
    </button>
  </div>
);

// What this list can do, behind an info icon.
const PAGES_TIPS = [
  "Click a line to jump the playhead to it",
  "Click the words to fix a typo",
  "Split a page: put the cursor between words and press Enter",
  "Merge into the page above: put the cursor at the start and press Delete",
  "New line on the same page: Shift+Enter (Line by Word, Line by Line, Full Page)",
  "Join two lines: put the cursor at the start of the line and press Delete",
  "Hover between lines and click + to add a page",
  "Hover a line and click the trash icon to delete it",
  "Retime a page by dragging it on the timeline",
];

const PagesInfo: React.FC = () => (
  <div className="group/info relative">
    <button
      type="button"
      aria-label="How Pages works"
      className="flex size-6 items-center justify-center rounded-[var(--editor-control-radius)] text-ink-3 transition-colors hover:bg-black/[0.06] hover:text-ink focus-visible:text-ink"
    >
      <Info className="size-3.5" />
    </button>
    <div className="pointer-events-none invisible absolute right-0 top-7 z-30 w-64 rounded-[var(--editor-control-radius)] border border-editor-starter-border bg-editor-control p-2.5 opacity-0 shadow-xl transition-opacity group-focus-within/info:visible group-focus-within/info:opacity-100 group-hover/info:visible group-hover/info:opacity-100">
      <ul className="space-y-1 text-[11px] leading-snug text-ink-2">
        {PAGES_TIPS.map((tip) => (
          <li key={tip} className="flex gap-1.5">
            <span className="text-ink-3">•</span>
            {tip}
          </li>
        ))}
      </ul>
    </div>
  </div>
);

// A thin hover zone between two rows: a blue line + "+" inserts a page into that gap.
const InsertDivider: React.FC<{ onAdd: () => void }> = ({ onAdd }) => {
  return (
    <div
      onClick={onAdd}
      title="Add a page here"
      className="group/ins relative flex h-2 cursor-pointer items-center justify-center"
    >
      <span className="h-px w-full bg-transparent transition-colors group-hover/ins:bg-blue-500/40" />
      <span className="absolute flex size-4 items-center justify-center rounded-full border border-blue-500/60 bg-app-bg opacity-0 transition-opacity group-hover/ins:opacity-100">
        <Plus className="size-3 text-blue-600" />
      </span>
    </div>
  );
};

export function CaptionPagesPanel({
  playerRef,
}: {
  playerRef: React.RefObject<PlayerRef | null>;
}) {
  const { items } = useAllItems();
  const { selectedItems } = useSelectedItems();
  const { setState } = useWriteContext();
  const stateRef = useCurrentStateAsRef();
  const { fps } = useFps();
  const currentFrame = useTimelinePosition({ playerRef });

  const captionItems = React.useMemo(() => {
    return Object.values(items)
      .filter((i): i is CaptionsItem => i.type === "captions")
      .sort((a, b) => a.from - b.from);
  }, [items]);

  // The page under the playhead, or in a gap the most recent page that has started.
  const activeItemId = React.useMemo(() => {
    if (captionItems.length === 0) return null;
    let lastStarted: CaptionsItem | null = null;
    for (const item of captionItems) {
      if (
        currentFrame >= item.from &&
        currentFrame < item.from + item.durationInFrames
      ) {
        return item.id;
      }
      if (item.from <= currentFrame) {
        lastStarted = item;
      }
    }
    return (lastStarted ?? captionItems[0]).id;
  }, [captionItems, currentFrame]);

  const panelRef = React.useRef<HTMLDivElement>(null);
  const rowRefs = React.useRef(new Map<string, HTMLDivElement>());

  // Center the page under the playhead, except while typing in this panel.
  React.useEffect(() => {
    if (!activeItemId) return;
    if (panelRef.current?.contains(document.activeElement)) return;
    rowRefs.current.get(activeItemId)?.scrollIntoView({ block: "center" });
  }, [activeItemId]);

  const selectAndSeek = React.useCallback(
    (item: CaptionsItem) => {
      playerRef.current?.seekTo(item.from);
      setState({
        update: (state) => ({ ...state, selectedItems: [item.id] }),
        commitToUndoStack: false,
      });
    },
    [playerRef, setState],
  );

  const deletePage = React.useCallback(
    (id: string) => {
      setState({
        update: (state) => deleteItems(state, [id]),
        commitToUndoStack: true,
      });
    },
    [setState],
  );

  // Add a page between two neighbours (either may be null at the ends), styled like a
  // neighbour, filling the gap (or ~1.2s). It gets its own caption asset so editing it never
  // touches another page.
  const addPageBetween = React.useCallback(
    (prev: CaptionsItem | null, next: CaptionsItem | null) => {
      const template = prev ?? next;
      if (!template) return;

      const minDur = Math.max(1, Math.round(fps * 0.3));
      const defaultDur = Math.round(fps * 1.2);

      const from = prev
        ? prev.from + prev.durationInFrames
        : Math.max(0, (next as CaptionsItem).from - defaultDur);
      const gap = next ? next.from - from : defaultDur;
      const durationInFrames =
        gap >= minDur ? Math.min(defaultDur, gap) : defaultDur;

      const startMs = (from / fps) * 1000;
      const endMs = ((from + durationInFrames) / fps) * 1000;
      const captions = seedPageCaptions("New caption", startMs, endMs);
      const newId = generateRandomId();

      setState({
        commitToUndoStack: true,
        update: (state) => {
          const { state: stateWithAsset, asset } = addCaptionAsset({
            state,
            captions,
            filename: `captions-${generateRandomId()}.srt`,
          });
          const tmpl = stateWithAsset.undoableState.items[template.id];
          if (!tmpl || tmpl.type !== "captions") return state;

          const newItem: CaptionsItem = {
            ...tmpl,
            id: newId,
            assetId: asset.id,
            from,
            durationInFrames,
            captionStartInSeconds: from / fps,
            isDraggingInTimeline: false,
            exactPage: true,
          };

          // The timeline's space-finder keeps the page from overlapping a sibling, which the
          // magnetic timeline would otherwise bump to another track.
          const space = findSpaceForItem({
            durationInFrames: newItem.durationInFrames,
            startAt: newItem.from,
            tracks: stateWithAsset.undoableState.tracks,
            startPosition: { type: "front" },
            stopOnFirstFound: true,
            items: stateWithAsset.undoableState.items,
          });
          const tracks = addItemInSpace({
            tracks: stateWithAsset.undoableState.tracks,
            item: newItem,
            space,
          });

          return {
            ...stateWithAsset,
            undoableState: {
              ...stateWithAsset.undoableState,
              items: {
                ...stateWithAsset.undoableState.items,
                [newId]: newItem,
              },
              tracks,
            },
            selectedItems: [newId],
          };
        },
      });

      playerRef.current?.seekTo(from);
    },
    [fps, setState, playerRef],
  );

  // Where to put the cursor after a split/merge re-renders the list.
  const [focusTarget, setFocusTarget] = React.useState<{
    id: string;
    caret: number;
  } | null>(null);
  const clearFocusTarget = React.useCallback(() => setFocusTarget(null), []);

  // Enter splits a page at a word boundary; Backspace at the start merges into the previous
  // one. Both apply the row's unsaved text first and keep every word's own timestamp.
  const splitPage = React.useCallback(
    (item: CaptionsItem, text: string, wordsBefore: number) => {
      const newId = generateRandomId();
      setState({
        commitToUndoStack: true,
        update: (state) => {
          const withEdit = applyRowText(state, item.id, text, fps);
          if (withEdit === state) return state;
          const { state: next, ids } = splitCaptionPage(
            withEdit,
            item.id,
            [wordsBefore],
            fps,
            newId,
          );
          return ids.length > 1 ? { ...next, selectedItems: [newId] } : state;
        },
      });
      // No-op if the split was rejected: no row has this id.
      setFocusTarget({ id: newId, caret: 0 });
    },
    [fps, setState],
  );

  const mergeIntoPrevious = React.useCallback(
    (item: CaptionsItem, prev: CaptionsItem | null, text: string) => {
      if (!prev) return;
      const prevAssetNow = stateRef.current?.undoableState.assets[prev.assetId];
      if (!prevAssetNow || prevAssetNow.type !== "caption") return;
      const joinCaret = prevAssetNow.captions
        .map((c) => c.text)
        .join("")
        .trim().length;
      setState({
        commitToUndoStack: true,
        update: (state) => {
          const it = state.undoableState.items[item.id];
          if (!it || it.type !== "captions") return state;
          const asset = state.undoableState.assets[it.assetId];
          if (!asset || asset.type !== "caption") return state;
          const windowStartMs = it.captionStartInSeconds * 1000;
          const tokens = retokenizePage(
            asset.captions,
            text,
            windowStartMs,
            windowStartMs + (it.durationInFrames / fps) * 1000,
          );
          const next = mergeCaptionPages(state, prev.id, it.id, fps, tokens);
          return next === state ? state : { ...next, selectedItems: [prev.id] };
        },
      });
      setFocusTarget({ id: prev.id, caret: joinCaret });
    },
    [fps, setState, stateRef],
  );

  return (
    <div
      ref={panelRef}
      className="min-h-0 w-full flex-1 overflow-auto bg-app-bg"
    >
      {captionItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
          <ListOrdered className="size-6 text-ink-3" />
          <p className="text-[12px] text-ink-2">No caption pages yet</p>
          <p className="max-w-[240px] text-[11px] text-ink-3">
            Pick a look in Styles and generate captions, then come back here to
            fix any typos page by page.
          </p>
        </div>
      ) : (
        <div className="flex flex-col px-2 pb-1">
          <div className="sticky top-0 z-20 flex h-8 items-center justify-between bg-app-bg pl-2">
            <span className="text-[11px] text-ink-3">
              {captionItems.length}{" "}
              {captionItems.length === 1 ? "page" : "pages"}
            </span>
            <PagesInfo />
          </div>
          <InsertDivider
            onAdd={() => addPageBetween(null, captionItems[0] ?? null)}
          />
          {captionItems.map((item, index) => (
            <React.Fragment key={item.id}>
              <CaptionPageRow
                item={item}
                index={index}
                isSelected={selectedItems.includes(item.id)}
                isActive={activeItemId === item.id}
                onSelect={() => selectAndSeek(item)}
                onDelete={() => deletePage(item.id)}
                onSplit={(text, wordsBefore) =>
                  splitPage(item, text, wordsBefore)
                }
                onMergeIntoPrevious={(text) =>
                  mergeIntoPrevious(item, captionItems[index - 1] ?? null, text)
                }
                focusCaret={
                  focusTarget?.id === item.id ? focusTarget.caret : null
                }
                onFocused={clearFocusTarget}
                rowRef={(el) => {
                  if (el) rowRefs.current.set(item.id, el);
                  else rowRefs.current.delete(item.id);
                }}
              />
              <InsertDivider
                onAdd={() =>
                  addPageBetween(item, captionItems[index + 1] ?? null)
                }
              />
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
