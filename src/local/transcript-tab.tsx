
import { PlayerRef } from "@remotion/player";
import { Check, ListFilter } from "lucide-react";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranscript } from "@/components/nle-editor/editor/edit-by-text/use-transcript";
import {
  SPEECH_GAP_MS,
  type TranscriptWord,
} from "@/components/nle-editor/editor/edit-by-text/transcript-model";
import { useTimelinePosition } from "@/components/nle-editor/editor/utils/use-timeline-position";

interface TranscriptTabProps {
  playerRef: React.RefObject<PlayerRef | null>;
}

/** Start a new paragraph when the speech pause exceeds this (source ms). */
const PARAGRAPH_GAP_MS = 700;

/**
 * Show a removable pause pill for in-cut silence longer than this (source ms).
 * Same threshold the model folds below, so every non-folded gap is a shown pause.
 */
const PAUSE_MS = SPEECH_GAP_MS;

/** Dot colors assigned to speakers in order of appearance. */
const SPEAKER_COLORS = ["#5481E8", "#F9838E", "#E2A24B", "#63C58B", "#B57EDC"];

interface Paragraph {
  words: TranscriptWord[];
  speaker?: string;
  /** Show a speaker header above this paragraph (speaker changed). */
  showSpeaker: boolean;
}

interface TranscriptSection {
  /** Stable React key (source sections and hook sections share the list). */
  key: string;
  /** Source asset the section's words come from. */
  assetKey: string;
  /** Header label (filename). */
  label: string;
  /** A pulled excerpt (hook) rather than a run of the body. */
  isHook: boolean;
  /** Sub-label under the header, e.g. the hook note. */
  note?: string;
  paragraphs: Paragraph[];
}

/** Current selection: a word-index range plus a viewport anchor for the toolbar. */
interface Selection {
  lo: number;
  hi: number;
  top: number;
  left: number;
}

/**
 * Edit-by-Text (Descript-style, non-destructive) Transcript tab.
 *
 * The whole-video transcript, segmented into paragraphs at speech pauses.
 * Included words render normal; cut words render struck-through and greyed
 * (still visible + selectable). Click / shift-click / drag selects whole words
 * (never mid-word), and stays selected until Escape / click-off; a floating
 * toolbar offers Cut or Restore. The view follows the playhead, but scrolling by
 * hand detaches it so you can read freely — it re-attaches only when you hit play
 * or click a word to seek. Nothing is destroyed — the full transcript is the canvas.
 */
export default function TranscriptTab({ playerRef }: TranscriptTabProps) {
  const {
    loading,
    words,
    fileLabels,
    cutWords,
    restoreWords,
    cutPause,
    restorePause,
    snippets,
  } = useTranscript();
  const currentFrame = useTimelinePosition({ playerRef });
  const bodyRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  // Word showing a Cut/Restore hover label, revealed only after a short dwell so
  // it doesn't flash while skimming the cursor across words.
  const [hoverWord, setHoverWord] = useState<number | null>(null);
  // "Hide deleted parts" filter — hides cut (struck-through) words for a clean
  // read of just the current cut.
  const [hideDeleted, setHideDeleted] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  // Map each diarized speaker id to a display name + color (order of appearance).
  const speakerInfo = useMemo(() => {
    const ids: string[] = [];
    for (const w of words) {
      if (w.speaker && !ids.includes(w.speaker)) ids.push(w.speaker);
    }
    return {
      multi: ids.length > 1,
      byId: new Map(
        ids.map((id, i) => [
          id,
          {
            name: `Speaker ${i + 1}`,
            color: SPEAKER_COLORS[i % SPEAKER_COLORS.length],
          },
        ]),
      ),
    };
  }, [words]);

  // Timeline items that are pulled out of source order (hooks).
  const pulledClipIds = useMemo(
    () => new Set(snippets.flatMap((s) => s.clipIds)),
    [snippets],
  );

  // Words are already in A-roll/playback order. Cut a new section wherever the
  // timeline jumps to a different part of a recording — a different file, or a
  // backward source jump (which is what a hook pulled to the front looks like).
  // Paragraphs still break on pauses / speaker changes within a section.
  const sections = useMemo(() => {
    const result: TranscriptSection[] = [];
    let prev: TranscriptWord | null = null;
    let lastParaSpeaker: string | undefined;
    for (const word of words) {
      const fileChange = prev != null && word.assetKey !== prev.assetKey;
      const sourceJump =
        prev != null &&
        word.assetKey === prev.assetKey &&
        word.sourceStartMs < prev.sourceStartMs;
      const startSection = fileChange || sourceJump;

      const pause =
        prev != null &&
        !startSection &&
        word.sourceStartMs - prev.sourceEndMs > PARAGRAPH_GAP_MS;
      const speakerChange =
        prev != null && !startSection && word.speaker !== prev.speaker;

      let section = result[result.length - 1];
      if (startSection || section == null) {
        section = {
          key: `sec-${word.index}`,
          assetKey: word.assetKey,
          label: fileLabels.get(word.assetKey) ?? word.assetKey,
          isHook: false,
          paragraphs: [],
        };
        result.push(section);
      }
      if (section.paragraphs.length === 0 || pause || speakerChange) {
        section.paragraphs.push({
          words: [],
          speaker: word.speaker,
          showSpeaker: speakerInfo.multi && word.speaker !== lastParaSpeaker,
        });
        lastParaSpeaker = word.speaker;
      }
      section.paragraphs[section.paragraphs.length - 1].words.push(word);
      prev = word;
    }
    // A section is a hook if its content is a pulled clip.
    for (const s of result) {
      const pulled = s.paragraphs.some((p) =>
        p.words.some((w) => w.itemId != null && pulledClipIds.has(w.itemId)),
      );
      s.isHook = pulled;
      if (pulled) s.note = "excerpt pulled from later";
    }
    return result;
  }, [words, fileLabels, speakerInfo, pulledClipIds]);

  // Show gray filename headers on non-hook sections only when >1 source file.
  const showFileHeaders =
    new Set(sections.filter((s) => !s.isHook).map((s) => s.assetKey)).size > 1;

  // Silence markers keyed by the preceding word's index:
  //  - "live": in-cut silence (same clip, gap > 0.5s) — removable.
  //  - "cut":  a pause we already removed (same recording, now split across two
  //            clips with source silence between) — restorable.
  const gapAfter = useMemo(() => {
    const map = new Map<number, { kind: "live" | "cut"; gapMs: number }>();
    for (let i = 0; i < words.length - 1; i++) {
      const a = words[i];
      const b = words[i + 1];
      if (!a.included || !b.included || a.itemId == null || b.itemId == null) {
        continue;
      }
      const gap = b.sourceStartMs - a.sourceEndMs;
      if (a.itemId === b.itemId) {
        if (gap > PAUSE_MS) map.set(a.index, { kind: "live", gapMs: gap });
      } else if (a.assetKey === b.assetKey && gap > 0) {
        map.set(a.index, { kind: "cut", gapMs: gap });
      }
    }
    return map;
  }, [words]);

  // The word under the playhead: the included word whose timeline range contains
  // the current frame, else the most-recently-started one (same rule the caption
  // page scroller uses, applied per word).
  /**
   * Words actually on the timeline, in playback order. Built once per
   * transcript so the per-frame lookup below can binary-search rather than walk
   * every word — a long recording is thousands of words, and this ran on every
   * animation frame.
   */
  const playable = useMemo(
    () =>
      words.filter(
        (w) =>
          w.included &&
          w.timelineFromFrame != null &&
          w.timelineToFrame != null,
      ),
    [words],
  );

  /**
   * Which word the playhead sits in, and which to scroll to. These change a
   * couple of times a second where `currentFrame` changes every frame, so the
   * render below depends on THESE and never on the frame itself.
   */
  const { activeWordIndex, playheadWordIndex } = useMemo(() => {
    let lo = 0;
    let hi = playable.length - 1;
    let lastStarted: number | null = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const w = playable[mid];
      if (w.timelineFromFrame! > currentFrame) {
        hi = mid - 1;
      } else {
        lastStarted = w.index;
        if (currentFrame < w.timelineToFrame!) {
          return { activeWordIndex: w.index, playheadWordIndex: w.index };
        }
        lo = mid + 1;
      }
    }
    // Between words: keep following the last one that started, but light
    // nothing — the behaviour the old strict containment test gave.
    return { activeWordIndex: lastStarted, playheadWordIndex: null };
  }, [playable, currentFrame]);

  // Follow the playhead: center the active word when it changes. Skipped while a
  // selection is open, or after the user scrolls by hand — manual scrolling
  // "detaches" the view so you can read freely, and it re-attaches only when you
  // hit play or click a word to seek (see onBodyScroll / the play listener).
  const activeWordRef = useRef<HTMLSpanElement>(null);
  const programmaticScrollUntil = useRef(0);
  const followPaused = useRef(false);
  useEffect(() => {
    if (activeWordIndex == null || selection != null || followPaused.current)
      return;
    programmaticScrollUntil.current = performance.now() + 250;
    activeWordRef.current?.scrollIntoView({ block: "center" });
  }, [activeWordIndex, selection]);

  // Hitting play re-attaches the playhead-follow (a manual scroll detached it).
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const onPlay = () => {
      followPaused.current = false;
    };
    player.addEventListener("play", onPlay);
    return () => player.removeEventListener("play", onPlay);
  }, [playerRef]);

  // Close the filter dropdown on an outside click.
  useEffect(() => {
    if (!filterOpen) return;
    const onDown = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [filterOpen]);

  const rangeHasIncluded =
    selection != null &&
    words.some(
      (w) => w.index >= selection.lo && w.index <= selection.hi && w.included,
    );

  const indicesInRange = useCallback((lo: number, hi: number) => {
    const out: number[] = [];
    for (let i = lo; i <= hi; i++) out.push(i);
    return out;
  }, []);

  const clearSelection = useCallback(() => setSelection(null), []);

  // Word-granular selection: click selects a word (persists until Escape / click
  // off), shift-click extends the range, drag selects a range. Never mid-word,
  // and never seeks — navigation is via scrolling (below).
  const anchorRef = useRef<number | null>(null);
  const dragging = useRef(false);
  const dragMoved = useRef(false);
  // Set on a plain (non-shift) mouse-down and cleared once the pointer moves, so
  // a mouse-up that never moved is treated as a click → seek there.
  const pendingClick = useRef<number | null>(null);
  const hoverIdxRef = useRef<number | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** The word directly under a point (cheap; used for the hover label). */
  const wordUnderPoint = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y);
    const wordEl = el instanceof Element ? el.closest("[data-widx]") : null;
    return wordEl instanceof HTMLElement && wordEl.dataset.widx != null
      ? Number(wordEl.dataset.widx)
      : null;
  };

  // Screen rect spanning the selected words, for anchoring the toolbar.
  const rectFor = (lo: number, hi: number) => {
    const body = bodyRef.current;
    const loEl = body?.querySelector<HTMLElement>(`[data-widx="${lo}"]`);
    const hiEl =
      body?.querySelector<HTMLElement>(`[data-widx="${hi}"]`) ?? loEl;
    if (!loEl || !hiEl) return { top: 8, left: 120 };
    const r1 = loEl.getBoundingClientRect();
    const r2 = hiEl.getBoundingClientRect();
    return {
      top: Math.min(r1.top, r2.top),
      left: (Math.min(r1.left, r2.left) + Math.max(r1.right, r2.right)) / 2,
    };
  };

  const setRange = (lo: number, hi: number) =>
    setSelection({ lo, hi, ...rectFor(lo, hi) });

  // The word nearest a pointer position — generous, so the whole line area (and
  // the gaps between words) is a hit target, not just the glyphs. Returns null
  // only when the pointer is well away from any text (empty area → deselect).
  /**
   * Word rects, cached for the duration of one drag.
   *
   * The fallback scan below reads a rect for EVERY word, and a rect read forces
   * layout — so doing it per mousemove on a long transcript meant thousands of
   * forced layouts per event and a selection that lagged behind the cursor.
   * Measured once when the drag starts; positions cannot change mid-drag
   * because the body does not reflow while the pointer is down.
   */
  const dragRects = useRef<{ idx: number; r: DOMRect }[] | null>(null);

  const measureWordRects = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return [];
    return Array.from(body.querySelectorAll<HTMLElement>("[data-widx]")).map(
      (el) => ({ idx: Number(el.dataset.widx), r: el.getBoundingClientRect() }),
    );
  }, []);

  /**
   * The word the pointer is actually on, or null.
   *
   * Distinct from `wordNearPoint`, which snaps to the closest word on the line
   * and therefore almost never returns null — that is why clicking in the empty
   * space beside a line could not clear the selection. Used for clicks; drags
   * keep using the lenient version so the range extends past a line's end.
   */
  const wordAtPoint = (x: number, y: number): number | null => {
    const direct = wordUnderPoint(x, y);
    if (direct != null) return direct;
    const body = bodyRef.current;
    if (!body) return null;
    for (const { idx, r } of dragRects.current ?? measureWordRects()) {
      if (x >= r.left - 2 && x <= r.right + 2 && y >= r.top && y <= r.bottom) {
        return idx;
      }
    }
    return null;
  };

  const wordNearPoint = (x: number, y: number): number | null => {
    const body = bodyRef.current;
    if (!body) return null;
    // The pointer is usually ON a word; that case is a single hit-test.
    const direct = wordUnderPoint(x, y);
    if (direct != null) return direct;

    const measured = dragRects.current ?? measureWordRects();
    if (measured.length === 0) return null;
    const onLine = measured.filter(
      ({ r }) => y >= r.top - 4 && y <= r.bottom + 4,
    );
    const pool = onLine.length ? onLine : measured;
    let nearest: number | null = null;
    let nearestDist = Infinity;
    for (const { idx, r } of pool) {
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const dy = onLine.length ? 0 : Math.abs((r.top + r.bottom) / 2 - y);
      const d = dx + dy;
      if (d < nearestDist) {
        nearestDist = d;
        nearest = idx;
      }
    }
    if (onLine.length === 0 && nearestDist > 60) return null;
    return nearest;
  };

  // Selection is handled at the body level (not per-word) so the drag hit zone
  // covers the whole line, not just the word glyph.
  const onBodyMouseDown = (e: React.MouseEvent) => {
    if (e.target instanceof Element && e.target.closest("button")) return;
    const idx = wordAtPoint(e.clientX, e.clientY);
    pendingClick.current = null;
    e.preventDefault();
    // A press starts a selection, so the single-word button gets out of the way.
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setHoverWord(null);

    if (idx == null) {
      // Empty space: drop the selection, but still arm a drag. Starting a
      // sweep from the margin should build a selection as soon as it reaches
      // words — the anchor is set by the first word the drag touches.
      clearSelection();
      anchorRef.current = null;
      dragRects.current = measureWordRects();
      dragging.current = true;
      dragMoved.current = false;
      return;
    }
    if (e.shiftKey && anchorRef.current != null) {
      setRange(
        Math.min(anchorRef.current, idx),
        Math.max(anchorRef.current, idx),
      );
      return;
    }
    anchorRef.current = idx;
    dragRects.current = measureWordRects();
    dragging.current = true;
    dragMoved.current = false;
    pendingClick.current = idx; // a click here (no drag) will seek
    setRange(idx, idx);
  };
  const onBodyMouseMove = (e: React.MouseEvent) => {
    if (dragging.current) {
      dragMoved.current = true;
      pendingClick.current = null; // it's a drag, not a click
      const idx = wordNearPoint(e.clientX, e.clientY);
      // A drag that began in empty space has no anchor yet; the first word it
      // reaches becomes one.
      if (anchorRef.current == null && idx != null) anchorRef.current = idx;
      if (idx != null && anchorRef.current != null) {
        setRange(
          Math.min(anchorRef.current, idx),
          Math.max(anchorRef.current, idx),
        );
      }
      return;
    }
    // Hover label, revealed after a short dwell on the same word.
    const idx = wordUnderPoint(e.clientX, e.clientY);
    if (idx !== hoverIdxRef.current) {
      hoverIdxRef.current = idx;
      setHoverWord(null);
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      if (idx != null) {
        hoverTimer.current = setTimeout(() => setHoverWord(idx), 300);
      }
    }
  };
  const onBodyMouseLeave = () => {
    hoverIdxRef.current = null;
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setHoverWord(null);
  };
  // A click (mouse-up with no drag) selects the word AND seeks the play bar to
  // it. The playhead-follow skips scrolling while a selection is open, so the
  // view doesn't jump.
  const onBodyMouseUp = () => {
    dragRects.current = null;
    if (pendingClick.current != null) {
      const frame = nearestIncludedFrame(pendingClick.current);
      if (frame != null) playerRef.current?.seekTo(frame);
      pendingClick.current = null;
      // Clicking to seek re-attaches the playhead-follow.
      followPaused.current = false;
    }
  };

  useEffect(() => {
    const onUp = () => {
      dragging.current = false;
      // Released outside the body: drop the measured rects too, or the next
      // drag would hit-test against stale positions.
      dragRects.current = null;
    };
    document.addEventListener("mouseup", onUp);
    return () => {
      document.removeEventListener("mouseup", onUp);
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    };
  }, []);

  const nearestIncludedFrame = (index: number): number | null => {
    for (let d = 0; d < words.length; d++) {
      const before = words[index - d];
      if (before?.included && before.timelineFromFrame != null)
        return before.timelineFromFrame;
      const after = words[index + d];
      if (after?.included && after.timelineFromFrame != null)
        return after.timelineFromFrame;
    }
    return null;
  };

  // A hand scroll detaches the playhead-follow: keep the reader wherever they
  // land instead of yanking back to the playhead. Re-attaches on play or a
  // click-to-seek. Ignores the follow effect's own programmatic scroll.
  const onBodyScroll = () => {
    // The toolbar is positioned in viewport coordinates, so it has to be
    // re-measured as the text moves under it or it sits over the wrong words.
    setSelection((sel) => (sel ? { ...sel, ...rectFor(sel.lo, sel.hi) } : sel));
    if (performance.now() < programmaticScrollUntil.current) return;
    followPaused.current = true;
  };

  // Keyboard: Delete/Backspace cuts the selection, Escape clears it.
  useEffect(() => {
    if (!selection) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        clearSelection();
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && rangeHasIncluded) {
        e.preventDefault();
        cutWords(indicesInRange(selection.lo, selection.hi));
        clearSelection();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selection, rangeHasIncluded, cutWords, clearSelection, indicesInRange]);

  // A silence pill. "live" = removable dead air (click cuts it, red on hover);
  // "cut" = an already-removed pause (click restores it, dashed + blue on hover).
  // `inline` flows within a paragraph; otherwise it sits on its own line.
  const pausePill = useCallback(
    (
      beforeIndex: number,
      gap: { kind: "live" | "cut"; gapMs: number },
      selected: boolean,
    ) => {
      const live = gap.kind === "live";
      // Hundredths, trailing zeros trimmed (e.g. 0.64s, 0.4s, 1.1s) — like Opus.
      const seconds = String(parseFloat((gap.gapMs / 1000).toFixed(2)));
      return (
        <button
          key={`gap-${beforeIndex}`}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={() =>
            live ? cutPause(beforeIndex) : restorePause(beforeIndex)
          }
          className={
            "group/pill relative mx-1 inline-block rounded-app px-1 align-middle text-[11px] leading-4 " +
            (selected
              ? "bg-app-accent/40 text-ink"
              : live
                ? "bg-app-raised text-ink-2 hover:bg-red-500/20 hover:text-red-600"
                : "border border-dashed border-app-hairline-strong text-ink-2 hover:border-app-accent hover:text-app-accent")
          }
        >
          {seconds}s
          <span className="pointer-events-none absolute -top-6 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-app border border-app-hairline-strong bg-app-surface px-1.5 py-0.5 text-[11px] font-medium text-ink opacity-0 shadow-lg transition-opacity group-hover/pill:opacity-100">
            {live ? "Remove pause" : "Restore pause"}
          </span>
        </button>
      );
    },
    [cutPause, restorePause],
  );
  /**
   * The rendered word list, memoised.
   *
   * `useTimelinePosition` re-renders this component on EVERY frame during
   * playback. Rebuilding thousands of word elements at 30-60fps is what made
   * playback stutter on a long transcript — and why hiding the cut words felt
   * faster: it just made the list shorter. Nothing in here depends on the frame
   * any more, only on which word is active, so on a normal frame this returns
   * the identical tree and React skips the subtree entirely.
   */
  const sectionNodes = useMemo(
    () =>
      sections.map((section) => {
        // With the filter on, drop sections/paragraphs that have no words left.
        const sectionVisible =
          !hideDeleted ||
          section.paragraphs.some((p) => p.words.some((w) => w.included));
        if (!sectionVisible) return null;
        return (
          <section key={section.key} className="mb-2">
            {section.isHook ? (
              <div className="pt-5 first:pt-0">
                <div className="mb-1 truncate text-[11px] font-semibold uppercase tracking-wide text-app-accent">
                  {section.label}
                  {section.note && (
                    <span className="ml-1.5 normal-case text-app-accent/80">
                      ({section.note})
                    </span>
                  )}
                </div>
                <div className="mb-3 h-px w-full bg-app-accent/40" />
              </div>
            ) : (
              showFileHeaders && (
                <div className="pt-5 first:pt-0">
                  <div className="mb-1 truncate text-[11px] font-medium uppercase tracking-wide text-ink-3">
                    {section.label}
                  </div>
                  <div className="mb-3 h-px w-full bg-app-hairline" />
                </div>
              )
            )}
            {section.paragraphs.map((para) => {
              const renderWords = hideDeleted
                ? para.words.filter((w) => w.included)
                : para.words;
              if (renderWords.length === 0) return null;
              const fullyCut = para.words.every((word) => !word.included);
              const speaker = para.speaker
                ? speakerInfo.byId.get(para.speaker)
                : undefined;
              return (
                <React.Fragment key={para.words[0].index}>
                  <div className="group relative">
                    {para.showSpeaker && speaker && (
                      <div className="mb-1 mt-1 flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: speaker.color }}
                        />
                        <span className="text-[12px] font-medium text-ink-2">
                          {speaker.name}
                        </span>
                      </div>
                    )}
                    <p className="mb-3 pr-2">
                      {renderWords.map((word) => {
                        const atPlayhead = word.index === playheadWordIndex;
                        // Pause AFTER this word — inline, so it reads as end-of-
                        // line silence (incl. the last word of the paragraph)
                        // rather than a floating block between paragraphs.
                        const pauseAfterWord = gapAfter.get(word.index);
                        const selected =
                          selection != null &&
                          word.index >= selection.lo &&
                          word.index <= selection.hi;
                        return (
                          <React.Fragment key={word.index}>
                            <span
                              data-widx={word.index}
                              ref={
                                word.index === activeWordIndex
                                  ? activeWordRef
                                  : undefined
                              }
                              className={[
                                "relative cursor-pointer rounded-app px-1.5 -mx-1 py-1 -my-1",
                                word.included
                                  ? "text-ink"
                                  : "text-ink-3 line-through decoration-neutral-500",
                                selected
                                  ? "bg-app-accent/30"
                                  : "hover:bg-app-raised",
                                atPlayhead && !selected
                                  ? "underline decoration-app-accent underline-offset-4"
                                  : "",
                              ].join(" ")}
                            >
                              {word.text}
                              {hoverWord === word.index &&
                                !selected &&
                                (() => {
                                  // Single-word action. A range is handled by the
                                  // selection toolbar, which is always visible.
                                  const isCut = word.included;
                                  return (
                                    <button
                                      type="button"
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                      }}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (isCut) cutWords([word.index]);
                                        else restoreWords([word.index]);
                                        clearSelection();
                                        setHoverWord(null);
                                      }}
                                      className="absolute -top-9 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-app border border-app-hairline-strong bg-app-surface px-2.5 py-1 text-[11px] font-medium text-ink no-underline shadow-xl transition-transform duration-100 hover:scale-110 hover:bg-app-raised active:scale-95 before:absolute before:left-0 before:top-full before:h-2.5 before:w-full before:content-['']"
                                    >
                                      {isCut ? "Cut" : "Restore"}
                                    </button>
                                  );
                                })()}
                            </span>
                            {/* Highlight the gap between two selected words so a
                                    multi-select reads as one continuous selection. */}
                            <span
                              className={
                                selection != null &&
                                word.index >= selection.lo &&
                                word.index + 1 <= selection.hi
                                  ? "bg-app-accent/30"
                                  : ""
                              }
                            >
                              {" "}
                            </span>
                            {pauseAfterWord
                              ? pausePill(
                                  word.index,
                                  pauseAfterWord,
                                  selection != null &&
                                    word.index >= selection.lo &&
                                    word.index + 1 <= selection.hi,
                                )
                              : null}
                          </React.Fragment>
                        );
                      })}
                    </p>
                    {/* Whole line was cut — hover to put it back. */}
                    {fullyCut && (
                      <button
                        type="button"
                        title="Restore this line to the cut"
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseUp={(e) => e.stopPropagation()}
                        onClick={() =>
                          restoreWords(
                            indicesInRange(
                              para.words[0].index,
                              para.words[para.words.length - 1].index,
                            ),
                          )
                        }
                        className="absolute right-0 top-0 flex items-center gap-1 rounded-app border border-app-hairline-strong bg-app-surface px-2 py-1 text-[11px] font-medium text-ink opacity-0 shadow-lg transition-opacity hover:bg-app-raised group-hover:opacity-100"
                      >
                        Restore
                      </button>
                    )}
                  </div>
                </React.Fragment>
              );
            })}
          </section>
        );
      }),
    [
      sections,
      hideDeleted,
      hoverWord,
      selection,
      activeWordIndex,
      playheadWordIndex,
      gapAfter,
      speakerInfo,
      showFileHeaders,
      indicesInRange,
      clearSelection,
      pausePill,
      cutWords,
      restoreWords,
    ],
  );

  // Transcripts are fetched when this tab first opens, so the empty state below
  // would otherwise flash "no transcript" on every cold open.
  if (loading) {
    return (
      <div className="flex-1 w-full bg-editor-starter-bg p-6">
        <div className="space-y-3">
          {[...Array(7)].map((_, row) => (
            <div key={row} className="flex flex-wrap gap-2">
              {[...Array(6 + ((row * 3) % 5))].map((__, word) => (
                <div
                  key={word}
                  className="h-3.5 animate-pulse rounded-app bg-app-surface"
                  style={{ width: 28 + ((row * 7 + word * 13) % 46) }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (words.length === 0) {
    return (
      <div className="flex-1 w-full flex items-center justify-center bg-editor-starter-bg p-6">
        <p className="max-w-xs text-center text-[13px] text-ink-2">
          No transcript is available for this project yet. Once it&apos;s
          transcribed, you&apos;ll be able to edit the cut by editing the text
          here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 w-full flex flex-col overflow-hidden bg-editor-starter-bg">
      {/* Filter bar */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-editor-starter-border pl-3 pr-1.5">
        <span className="text-[12px] font-medium text-ink">
          Transcript
        </span>
        <div ref={filterRef} className="relative">
          <button
            type="button"
            onClick={() => setFilterOpen((o) => !o)}
            className={
              "flex h-6 items-center gap-1.5 rounded-app px-2 text-[11px] font-medium " +
              (hideDeleted
                ? "bg-app-accent/15 text-ink"
                : "text-ink-2 hover:bg-app-raised hover:text-ink")
            }
          >
            <ListFilter size={13} />
            {hideDeleted ? "Hide deleted parts" : "Show all"}
          </button>
          {filterOpen && (
            <div className="absolute right-0 top-full z-40 mt-1 w-52 overflow-hidden rounded-app-card border border-app-hairline-strong bg-app-surface py-1 shadow-xl">
              <button
                type="button"
                onClick={() => setHideDeleted((h) => !h)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-ink hover:bg-app-raised"
              >
                <Check
                  size={14}
                  className={
                    "text-app-accent " +
                    (hideDeleted ? "opacity-100" : "opacity-0")
                  }
                />
                Hide deleted parts
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <div
          ref={bodyRef}
          onMouseDown={onBodyMouseDown}
          onMouseMove={onBodyMouseMove}
          onMouseUp={onBodyMouseUp}
          onMouseLeave={onBodyMouseLeave}
          onScroll={onBodyScroll}
          className="absolute inset-0 select-none overflow-auto custom-scroll px-4 py-3 text-[13px] leading-6"
        >
          {sectionNodes}
        </div>
      </div>

      {/*
        Action bar for the current selection.
        Anchored on the rect `setRange` already measured. It is deliberately NOT
        tied to hover: a drag-select used to leave nothing on screen until you
        dwelt 300ms on a word, so the selection looked inert.
      */}
      {selection != null && (
        <div
          className="fixed z-40 -translate-x-1/2 -translate-y-full pb-2"
          style={{ top: selection.top, left: selection.left }}
        >
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              const targets = indicesInRange(selection.lo, selection.hi);
              if (rangeHasIncluded) cutWords(targets);
              else restoreWords(targets);
              clearSelection();
            }}
            className={
              "whitespace-nowrap rounded-app px-3 py-1.5 text-[12px] font-semibold text-ink shadow-xl transition-transform duration-100 hover:scale-105 active:scale-95 " +
              (rangeHasIncluded
                ? "bg-red-600 hover:bg-red-500"
                : "bg-app-accent hover:bg-app-accent/90")
            }
          >
            {rangeHasIncluded ? "Cut" : "Restore"}
            <span className="ml-1.5 font-normal opacity-70">
              {selection.hi - selection.lo + 1} word
              {selection.hi === selection.lo ? "" : "s"}
            </span>
          </button>
        </div>
      )}

      <div className="border-t border-editor-starter-border px-3 py-1.5 text-[11px] text-ink-3">
        Click to seek · shift-click / drag to select · Delete or hover → Cut ·
        struck-through = cut out
      </div>
    </div>
  );
}
