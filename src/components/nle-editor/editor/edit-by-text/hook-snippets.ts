import type { TranscriptWord } from "./transcript-model";

/**
 * Hook-pull / reorder detection for the Transcript tab.
 *
 * The transcript body is source-ordered (a rough cut plays its recording front
 * to back, so source order == timeline order). A **hook pull** breaks that: a
 * sub-range of the recording is duplicated (or moved) to the front, so one or
 * more clips sit on the timeline OUT of source order. Those clips are invisible
 * in a source-ordered transcript — nothing shows that the video actually opens
 * with them.
 *
 * This module finds them. The "body spine" is the longest run of clips that IS
 * in source order (the main through-line); every clip off that spine is a pulled
 * snippet, surfaced as a card at its timeline position (see the Transcript tab).
 *
 * Pure (no React / editor context) so it is unit-testable in isolation.
 */

/** Minimal clip shape needed for detection: timeline `from` + source window. */
export interface SnippetClip {
  id: string;
  /** Timeline position (frames). */
  from: number;
  /** Source-media window this clip exposes (ms). */
  sourceStartMs: number;
  sourceEndMs: number;
}

/** A run of clips pulled out of source order (e.g. a hook at the front). */
export interface HookSnippet {
  /** Timeline items making up this snippet, in timeline order. */
  clipIds: string[];
  /** Timeline position (frames) of the snippet's first clip. */
  timelineFrom: number;
  /** The snippet's source ranges (one per clip), in timeline order. */
  sourceRanges: { startMs: number; endMs: number }[];
  /** Transcript word indices whose source overlaps the snippet (card content). */
  wordIndices: number[];
  /**
   * Source ms of the body word the card should render just BEFORE — i.e. the
   * source start of the first spine clip after this snippet on the timeline.
   * `null` when the snippet trails the whole body (render it last).
   */
  anchorSourceMs: number | null;
  /** Full-transcript word just before the snippet's source range (greyed context). */
  contextBeforeIndex: number | null;
  /** Full-transcript word just after the snippet's source range (greyed context). */
  contextAfterIndex: number | null;
}

/**
 * Indices (into `clips`, assumed sorted by `from`) of the longest subsequence
 * whose source start strictly increases — the body spine. O(n²), fine for the
 * handful of clips a timeline holds.
 *
 * A hook is short and duplicated from the body, so the body run is normally the
 * clear winner. When two runs tie on length (a contrived / degenerate timeline),
 * prefer the one that covers the most source, then the one starting earliest in
 * the recording — the through-line, not a pulled snippet.
 */
export const bodySpineIndices = (clips: SnippetClip[]): number[] => {
  const n = clips.length;
  if (n === 0) return [];
  const len = new Array<number>(n).fill(1);
  const prev = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (
        clips[j].sourceStartMs < clips[i].sourceStartMs &&
        len[j] + 1 > len[i]
      ) {
        len[i] = len[j] + 1;
        prev[i] = j;
      }
    }
  }

  const reconstruct = (end: number): number[] => {
    const seq: number[] = [];
    for (let i = end; i >= 0; i = prev[i]) seq.push(i);
    return seq.reverse();
  };
  const coverage = (seq: number[]): number =>
    seq.reduce(
      (sum, i) => sum + (clips[i].sourceEndMs - clips[i].sourceStartMs),
      0,
    );

  const maxLen = Math.max(...len);
  let best: number[] | null = null;
  for (let i = 0; i < n; i++) {
    if (len[i] !== maxLen) continue;
    const seq = reconstruct(i);
    if (
      best === null ||
      coverage(seq) > coverage(best) ||
      (coverage(seq) === coverage(best) &&
        clips[seq[0]].sourceStartMs < clips[best[0]].sourceStartMs)
    ) {
      best = seq;
    }
  }
  return best ?? [];
};

/**
 * Detect pulled snippets: clips off the body spine, grouped into maximal
 * timeline-consecutive runs. Returns them in timeline order.
 */
export const detectSnippets = (
  clipsUnsorted: SnippetClip[],
  words: TranscriptWord[],
): HookSnippet[] => {
  const clips = [...clipsUnsorted].sort((a, b) => a.from - b.from);
  const spine = new Set(bodySpineIndices(clips));

  const snippets: HookSnippet[] = [];
  let i = 0;
  while (i < clips.length) {
    if (spine.has(i)) {
      i++;
      continue;
    }
    // Consume a maximal run of consecutive off-spine clips.
    const run: SnippetClip[] = [];
    while (i < clips.length && !spine.has(i)) {
      run.push(clips[i]);
      i++;
    }

    const timelineFrom = run[0].from;
    const minSrc = Math.min(...run.map((c) => c.sourceStartMs));
    const maxSrc = Math.max(...run.map((c) => c.sourceEndMs));

    const wordIndices = words
      .filter((w) => w.sourceEndMs > minSrc && w.sourceStartMs < maxSrc)
      .map((w) => w.index);

    // Card renders before the first spine clip that follows this run in time.
    const nextSpine = clips.find(
      (c, idx) => spine.has(idx) && c.from > timelineFrom,
    );

    // Source-neighbours of the pulled range, for greyed "where it came from" context.
    const before = words
      .filter((w) => w.sourceEndMs <= minSrc)
      .sort((a, b) => b.sourceEndMs - a.sourceEndMs)[0];
    const after = words
      .filter((w) => w.sourceStartMs >= maxSrc)
      .sort((a, b) => a.sourceStartMs - b.sourceStartMs)[0];

    snippets.push({
      clipIds: run.map((c) => c.id),
      timelineFrom,
      sourceRanges: run.map((c) => ({
        startMs: c.sourceStartMs,
        endMs: c.sourceEndMs,
      })),
      wordIndices,
      anchorSourceMs: nextSpine ? nextSpine.sourceStartMs : null,
      contextBeforeIndex: before ? before.index : null,
      contextAfterIndex: after ? after.index : null,
    });
  }
  return snippets;
};
