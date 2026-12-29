import { Caption } from "@remotion/captions";
import { CaptionAsset } from "../../assets/assets";
import { CaptionsItem } from "../../items/captions/captions-item-type";
import { createContextAwareCaptions } from "../../items/captions/create-context-aware-captions";
import {
  mergePageWords,
  splitPageWords,
  toCaptions,
  toWordUnits,
} from "../../items/captions/page-words";
import { generateRandomId } from "../../utils/generate-random-id";
import { EditorState } from "../types";
import { addCaptionAsset } from "./add-caption-asset";
import { deleteItems } from "./delete-items";

/**
 * Split, merge and re-cut caption pages (one CaptionsItem per page). Used by the
 * Pages panel's Enter/Backspace and by mode switches into/out of Single Line.
 * Every page these produce is flagged exactPage: what the row says is on screen.
 * A split keeps each half's manual line breaks; a merge or re-cut drops them, so
 * the joined text flows into automatic lines.
 */

const getPage = (state: EditorState, id: string) => {
  const item = state.undoableState.items[id];
  if (!item || item.type !== "captions") return null;
  const asset = state.undoableState.assets[item.assetId];
  if (!asset || asset.type !== "caption") return null;
  return { item, asset };
};

/**
 * Write a page's tokens to its asset. A timeline split leaves two items sharing
 * one asset, so a shared asset gets a fresh copy rather than being edited out
 * from under its sibling.
 */
export const writePageAsset = (
  state: EditorState,
  item: CaptionsItem,
  captions: Caption[],
  ignoreItemId?: string,
): { state: EditorState; assetId: string } => {
  const shared = Object.values(state.undoableState.items).some(
    (o) =>
      o.id !== item.id &&
      o.id !== ignoreItemId &&
      o.type === "captions" &&
      o.assetId === item.assetId,
  );
  if (shared) {
    const added = addCaptionAsset({
      state,
      captions,
      filename: `captions-${generateRandomId()}.srt`,
    });
    return { state: added.state, assetId: added.asset.id };
  }
  return {
    state: {
      ...state,
      undoableState: {
        ...state.undoableState,
        assets: {
          ...state.undoableState.assets,
          [item.assetId]: {
            ...(state.undoableState.assets[item.assetId] as CaptionAsset),
            captions,
          },
        },
      },
    },
    assetId: item.assetId,
  };
};

/**
 * Split one page before word `k`. The boundary is where the second half's first
 * word starts, floored to a frame so the new page never starts after its first
 * word (the renderer drops words that start before their page).
 */
const splitOnce = (
  state: EditorState,
  itemId: string,
  k: number,
  fps: number,
  newId: string,
): EditorState | null => {
  const page = getPage(state, itemId);
  if (!page || page.item.durationInFrames < 2) return null;
  const { item: it, asset } = page;
  const split = splitPageWords(asset.captions, k);
  if (!split) return null;

  const windowStartMs = it.captionStartInSeconds * 1000;
  const firstDur = Math.min(
    it.durationInFrames - 1,
    Math.max(1, Math.floor(((split.splitMs - windowStartMs) / 1000) * fps)),
  );

  const breaks = it.lineBreaks;
  const firstBreaks = breaks?.filter((b) => b < k);
  const secondBreaks = breaks?.filter((b) => b > k).map((b) => b - k);

  const withFirst = writePageAsset(state, it, split.first);
  const { state: withSecond, asset: secondAsset } = addCaptionAsset({
    state: withFirst.state,
    captions: split.second,
    filename: `captions-${generateRandomId()}.srt`,
  });
  const secondItem: CaptionsItem = {
    ...it,
    id: newId,
    assetId: secondAsset.id,
    from: it.from + firstDur,
    durationInFrames: it.durationInFrames - firstDur,
    captionStartInSeconds: Math.min(
      it.captionStartInSeconds + firstDur / fps,
      split.splitMs / 1000,
    ),
    overlaySolidId: undefined,
    isDraggingInTimeline: false,
    exactPage: true,
    lineBreaks: secondBreaks,
  };

  return {
    ...withSecond,
    undoableState: {
      ...withSecond.undoableState,
      items: {
        ...withSecond.undoableState.items,
        [it.id]: {
          ...it,
          assetId: withFirst.assetId,
          durationInFrames: firstDur,
          exactPage: true,
          lineBreaks: firstBreaks,
        },
        [newId]: secondItem,
      },
      // Same track as the original, directly after it.
      tracks: withSecond.undoableState.tracks.map((t) => {
        const at = t.items.indexOf(it.id);
        if (at === -1) return t;
        const items = [...t.items];
        items.splice(at + 1, 0, newId);
        return { ...t, items };
      }),
    },
  };
};

/**
 * Split a page at each word count in `cuts` (words before the cut). Returns the
 * resulting page ids in order; `firstNewId` names the page after the first cut.
 */
export const splitCaptionPage = (
  state: EditorState,
  itemId: string,
  cuts: number[],
  fps: number,
  firstNewId?: string,
): { state: EditorState; ids: string[] } => {
  const ids = [itemId];
  let next = state;
  let consumed = 0;
  const sorted = [...new Set(cuts)].sort((a, b) => a - b);
  for (const cut of sorted) {
    const newId =
      ids.length === 1 && firstNewId ? firstNewId : generateRandomId();
    const result = splitOnce(
      next,
      ids[ids.length - 1],
      cut - consumed,
      fps,
      newId,
    );
    if (!result) continue;
    next = result;
    ids.push(newId);
    consumed = cut;
  }
  return { state: next, ids };
};

/**
 * Fold `secondId` into `firstId`. The second page's word times are shifted into
 * the first page's source-time frame, so a cut between them doesn't misplace its
 * words. `secondTokens` overrides the second page's tokens (unsaved text edits).
 */
export const mergeCaptionPages = (
  state: EditorState,
  firstId: string,
  secondId: string,
  fps: number,
  secondTokens?: Caption[],
): EditorState => {
  const first = getPage(state, firstId);
  const second = getPage(state, secondId);
  if (!first || !second) return state;
  const { item: pv, asset: prevAsset } = first;
  const { item: it } = second;
  const tokens = secondTokens ?? second.asset.captions;

  const shiftMs =
    ((it.from - pv.from) / fps -
      (it.captionStartInSeconds - pv.captionStartInSeconds)) *
    1000;
  // Halves of a timeline split already share every word.
  const merged =
    pv.assetId === it.assetId
      ? tokens
      : mergePageWords(prevAsset.captions, tokens, shiftMs);

  // The merged-away page is being deleted, so it doesn't count as a sharer.
  const withMerged = writePageAsset(state, pv, merged, it.id);
  const end = Math.max(
    pv.from + pv.durationInFrames,
    it.from + it.durationInFrames,
  );
  return deleteItems(
    {
      ...withMerged.state,
      undoableState: {
        ...withMerged.state.undoableState,
        items: {
          ...withMerged.state.undoableState.items,
          [pv.id]: {
            ...pv,
            assetId: withMerged.assetId,
            durationInFrames: end - pv.from,
            exactPage: true,
            lineBreaks: undefined,
          },
        },
      },
    },
    [it.id],
  );
};

export type PageCutOptions = {
  singleLine: boolean;
  maxCharsPerLine?: number;
  linesPerPage?: number;
};

// Word counts before each page boundary when `captions` is paginated.
const pageCuts = (captions: Caption[], opts: PageCutOptions): number[] => {
  const { pages } = createContextAwareCaptions(captions, opts);
  const cuts: number[] = [];
  let count = 0;
  for (const page of pages.slice(0, -1)) {
    count += page.tokens.length;
    cuts.push(count);
  }
  return cuts;
};

/**
 * Re-cut pages for a new mode or max-characters setting: runs of back-to-back
 * pages from the same stretch of source merge, then re-paginate. Text edits
 * survive because this works from the pages' own word tokens, not the
 * transcript; manual splits inside a run are re-flowed.
 */
export const recutCaptionPages = (
  state: EditorState,
  ids: string[],
  opts: PageCutOptions,
  fps: number,
): EditorState => {
  const pages = ids
    .map((id) => getPage(state, id)?.item)
    .filter((it): it is CaptionsItem => it != null)
    .sort((a, b) => a.from - b.from);

  // Contiguous runs (no cut between, at most a frame apart) paginate together.
  const groups: CaptionsItem[][] = [];
  for (const page of pages) {
    const run = groups[groups.length - 1];
    const prev = run?.[run.length - 1];
    const contiguous =
      prev != null &&
      page.from <= prev.from + prev.durationInFrames + 1 &&
      Math.abs(
        (page.from - prev.from) / fps -
          (page.captionStartInSeconds - prev.captionStartInSeconds),
      ) < 0.05;
    if (contiguous) run.push(page);
    else groups.push([page]);
  }

  let next = state;
  for (const [head, ...rest] of groups) {
    for (const page of rest) {
      next = mergeCaptionPages(next, head.id, page.id, fps);
    }
    const merged = getPage(next, head.id);
    if (!merged) continue;
    // One token per word, so pagination's token counts are word counts.
    const words = toCaptions(toWordUnits(merged.asset.captions));
    const written = writePageAsset(next, merged.item, words);
    next = {
      ...written.state,
      undoableState: {
        ...written.state.undoableState,
        items: {
          ...written.state.undoableState.items,
          [head.id]: {
            ...merged.item,
            assetId: written.assetId,
            exactPage: true,
            maxCharsPerLine: opts.maxCharsPerLine,
            linesPerPage: opts.linesPerPage,
            lineBreaks: undefined,
          },
        },
      },
    };
    next = splitCaptionPage(next, head.id, pageCuts(words, opts), fps).state;
  }
  return next;
};
