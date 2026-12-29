import { CaptionAsset } from "../assets/assets";
import { getAssetFromItem } from "../assets/utils";
import { CaptionsItem } from "../items/captions/captions-item-type";
import { EditorStarterItem } from "../items/item-type";
import { extendLeft } from "../state/actions/extend-left";
import { extendRight } from "../state/actions/extend-right";
import { removeItems } from "../state/actions/remove-items";
import { EditorState } from "../state/types";
import { generateRandomId } from "./generate-random-id";
import { getLinkage } from "./linking";
import {
  getMainTrackIndex,
  isMagnetic,
  sortTracksByFrom,
} from "./magnetic-timeline";
import { removeEmptyTracks } from "./remove-empty-tracks";
import { trimItemEnd, trimItemStart } from "./trim-item";

const NO_IDS: ReadonlySet<string> = new Set<string>();

const union = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  b.size === 0 ? a : new Set([...a, ...b]);

/**
 * A caption page with [start, end) taken out of it: the words said in the cut
 * go and the later ones move up, so every word stays on the one it was said
 * with. Works on a copy of the words (an asset can be shared). Null when no
 * word is left.
 */
const cutCaptionPage = (
  item: CaptionsItem,
  asset: CaptionAsset,
  start: number,
  end: number,
  fps: number,
): { item: CaptionsItem; asset: CaptionAsset } | null => {
  const [s, e, L] = [start / fps, end / fps, (end - start) / fps];
  const off = item.from / fps - item.captionStartInSeconds;
  const map = (t: number) => (t >= e ? t - L : Math.min(t, s));
  const from = Math.min(item.from, start);
  const to = Math.round(map((item.from + item.durationInFrames) / fps) * fps);
  const nextOff = item.from < start ? off : off - L;
  const captions = asset.captions.flatMap((w) => {
    const [a, b] = [w.startMs / 1000 + off, w.endMs / 1000 + off];
    const mid = (a + b) / 2;
    if ((mid >= s && mid < e) || map(a) >= to / fps) return [];
    const [a2, b2] = [map(a) - nextOff, Math.max(map(a), map(b)) - nextOff];
    return [{ ...w, startMs: Math.round(a2 * 1000), endMs: Math.round(b2 * 1000), timestampMs: Math.round(a2 * 1000) }];
  });
  if (!captions.length || to <= from) return null;
  captions[0] = { ...captions[0], text: captions[0].text.trimStart() };
  return {
    item: { ...item, from, durationInFrames: to - from, captionStartInSeconds: from / fps - nextOff },
    asset: { ...asset, id: generateRandomId(), captions, size: new Blob([JSON.stringify(captions)]).size },
  };
};

/**
 * Takes the frames [start, end) out of the timeline on every track: later clips
 * move left, clips inside go, clips it cuts into are trimmed. Items Linkage
 * leaves on their own clock (music beds, everything while Linkage is off) are
 * not touched. A caller that already changed `state` passes `absoluteIds` read
 * from the state the edit started in, or the rule is judged on half an edit.
 */
export const removeTimeRange = ({
  state,
  start,
  end,
  skipIds: callerSkipIds = NO_IDS,
  cutThroughIds = NO_IDS,
  absoluteIds = getLinkage(state).absoluteIds,
}: {
  state: EditorState;
  start: number;
  end: number;
  absoluteIds?: ReadonlySet<string>;
  /** Clips the caller already edited. */
  skipIds?: ReadonlySet<string>;
  /** Clips running right across the range that must stay in sync after it: the range is cut out of them. Others just get shorter. */
  cutThroughIds?: ReadonlySet<string>;
}): EditorState => {
  const length = end - start;
  if (length <= 0) {
    return state;
  }

  const skipIds = union(callerSkipIds, absoluteIds);
  const { fps, tracks } = state.undoableState;
  const items = { ...state.undoableState.items };
  let { assets } = state.undoableState;
  let { assetStatus } = state;
  const gone: string[] = [];
  const piecesAfter = new Map<string, EditorStarterItem>();

  for (const item of Object.values(state.undoableState.items)) {
    if (skipIds.has(item.id)) {
      continue;
    }

    const itemEnd = item.from + item.durationInFrames;

    if (itemEnd <= start) {
      continue;
    }

    if (item.from >= end) {
      items[item.id] = { ...item, from: item.from - length };
      continue;
    }

    if (item.from >= start && itemEnd <= end) {
      gone.push(item.id);
      continue;
    }

    const words = item.type === "captions" ? assets[item.assetId] : undefined;
    if (item.type === "captions" && words?.type === "caption") {
      const page = cutCaptionPage(item, words, start, end, fps);
      if (!page) {
        gone.push(item.id);
        continue;
      }
      items[item.id] = { ...page.item, assetId: page.asset.id };
      assets = { ...assets, [page.asset.id]: page.asset };
      assetStatus = { ...assetStatus, [page.asset.id]: assetStatus[item.assetId] ?? { type: "uploaded" } };
      continue;
    }

    if (item.from < start && itemEnd > end) {
      if (!cutThroughIds.has(item.id)) {
        items[item.id] = {
          ...item,
          durationInFrames: item.durationInFrames - length,
        };
        continue;
      }

      const before = trimItemEnd({ item, frame: start, fps });
      const after = trimItemStart({ item, frame: end, fps });
      if (before && after) {
        items[item.id] = before;
        piecesAfter.set(item.id, {
          ...after,
          id: generateRandomId(),
          from: start,
        });
      }
      continue;
    }

    if (item.from < start) {
      items[item.id] = trimItemEnd({ item, frame: start, fps }) ?? item;
      continue;
    }

    const trimmed = trimItemStart({ item, frame: end, fps });
    if (trimmed) {
      items[item.id] = { ...trimmed, from: start };
    }
  }

  for (const piece of piecesAfter.values()) {
    items[piece.id] = piece;
  }

  const nextTracks =
    piecesAfter.size === 0
      ? tracks
      : tracks.map((track) =>
          track.items.some((id) => piecesAfter.has(id))
            ? {
                ...track,
                items: track.items.flatMap((id) => {
                  const piece = piecesAfter.get(id);
                  return piece ? [id, piece.id] : [id];
                }),
              }
            : track,
        );

  // Timed comments stay on the moment they were left on; one inside the cut moves to where the cut closes.
  const comments = state.undoableState.comments?.map((c) =>
    c.general || c.frame < start ? c : { ...c, frame: Math.max(start, c.frame - length) },
  );

  return removeItems(
    {
      ...state,
      assetStatus,
      undoableState: { ...state.undoableState, items, assets, tracks: nextTracks, ...(comments ? { comments } : {}) },
    },
    gone,
  );
};

/**
 * Opens `length` frames of room at `at`: clips starting there or later move
 * right, except the ones Linkage leaves on their own clock.
 */
export const insertTimeGap = ({
  state,
  at,
  length,
  skipIds: callerSkipIds = NO_IDS,
  absoluteIds = getLinkage(state).absoluteIds,
}: {
  state: EditorState;
  at: number;
  length: number;
  skipIds?: ReadonlySet<string>;
  absoluteIds?: ReadonlySet<string>;
}): EditorState => {
  if (length <= 0) {
    return state;
  }

  const skipIds = union(callerSkipIds, absoluteIds);

  const items = { ...state.undoableState.items };
  let changed = false;

  for (const item of Object.values(state.undoableState.items)) {
    if (skipIds.has(item.id) || item.from < at) {
      continue;
    }
    items[item.id] = { ...item, from: item.from + length };
    changed = true;
  }
  const comments = state.undoableState.comments?.map((c) => (c.general || c.frame < at ? c : { ...c, frame: c.frame + length }));
  changed ||= !!comments?.some((c, i) => c !== state.undoableState.comments![i]);

  return changed
    ? { ...state, undoableState: { ...state.undoableState, items, ...(comments ? { comments } : {}) } }
    : state;
};

/**
 * One trim-handle drag, worked out from the state the drag started in so every
 * pointer move gives the same answer for the same offset.
 * Magnetic V1 clips (and clips linked to them) ripple: they keep their start and
 * the time they gain or lose is added to or taken from every track. Everything
 * else is a plain trim that stops at the neighbouring clip.
 */
export const applyTrimGesture = ({
  base,
  ids,
  side,
  offsetInFrames,
  pixelsPerFrame,
  visibleFrames,
}: {
  base: EditorState;
  ids: string[];
  side: "left" | "right";
  offsetInFrames: number;
  pixelsPerFrame: number;
  visibleFrames: number;
}): EditorState => {
  const { tracks, items, fps, assets } = base.undoableState;

  const trackIndexOf = new Map<string, number>();
  tracks.forEach((track, index) => {
    for (const id of track.items) {
      trackIndexOf.set(id, index);
    }
  });

  const trimmedIds = ids.filter((id) => items[id] && trackIndexOf.has(id));
  if (trimmedIds.length === 0) {
    return base;
  }

  const primaryIndex = getMainTrackIndex(tracks);
  const anchors = isMagnetic(base.undoableState)
    ? trimmedIds.filter((id) => trackIndexOf.get(id) === primaryIndex)
    : [];
  const anchorLinkIds = new Set(
    anchors.map((id) => items[id].linkId).filter(Boolean),
  );
  const ripples = (id: string) =>
    anchors.includes(id) || anchorLinkIds.has(items[id].linkId);

  const sortedTrackItems = new Map<number, string[]>();
  const sortedItemsOfTrack = (trackIndex: number) => {
    let sorted = sortedTrackItems.get(trackIndex);
    if (!sorted) {
      sorted = [...tracks[trackIndex].items].sort(
        (a, b) => items[a].from - items[b].from,
      );
      sortedTrackItems.set(trackIndex, sorted);
    }
    return sorted;
  };

  const trimOne = (id: string, offset: number): EditorStarterItem => {
    const item = items[id];
    const trackItemsSorted = sortedItemsOfTrack(trackIndexOf.get(id) as number);
    const shared = {
      prevItem: item,
      offsetInFrames: offset,
      trackItemsSorted,
      itemIndex: trackItemsSorted.indexOf(id),
      items,
      fps,
      initialFrom: item.from,
      initialDurationInFrames: item.durationInFrames,
      pixelsPerFrame,
      // A rippling clip pushes its neighbours along instead of stopping at them.
      ignoreTrackBlocking: ripples(id),
    };

    return side === "left"
      ? extendLeft(shared)
      : extendRight({
          ...shared,
          asset: getAssetFromItem({ item, assets }),
          visibleFrames,
        });
  };

  const edgeMove = (id: string, trimmed: EditorStarterItem) =>
    side === "left"
      ? trimmed.from - items[id].from
      : trimmed.durationInFrames - items[id].durationInFrames;

  // Linked clips must move their edge by the same amount or they lose sync, so
  // a link group goes only as far as its most limited clip allows.
  const groups = new Map<string, string[]>();
  for (const id of trimmedIds) {
    const key = items[id].linkId ?? id;
    groups.set(key, [...(groups.get(key) ?? []), id]);
  }

  const moveOf = new Map<string, number>();
  for (const members of groups.values()) {
    const moves = members.map((id) =>
      edgeMove(id, trimOne(id, offsetInFrames)),
    );
    const shared =
      offsetInFrames >= 0 ? Math.min(...moves) : Math.max(...moves);
    for (const id of members) {
      moveOf.set(id, shared);
    }
  }

  // Same object back when nothing moved, so a blocked drag adds no undo step.
  if (trimmedIds.every((id) => moveOf.get(id) === 0)) {
    return base;
  }

  const nextItems = { ...items };
  for (const id of trimmedIds) {
    const trimmed = trimOne(id, moveOf.get(id) as number);
    nextItems[id] =
      side === "left" && ripples(id)
        ? { ...trimmed, from: items[id].from }
        : trimmed;
  }

  let state: EditorState = {
    ...base,
    undoableState: { ...base.undoableState, items: nextItems },
  };

  const { absoluteIds } = getLinkage(base);

  // Right to left, so each earlier range is still where the drag found it.
  const anchorsLastFirst = [...anchors].sort(
    (a, b) => items[b].from - items[a].from,
  );

  for (const id of anchorsLastFirst) {
    const before = items[id];
    const move = moveOf.get(id) as number;
    if (move === 0) {
      continue;
    }

    const linked = before.linkId
      ? Object.values(items).filter((item) => item.linkId === before.linkId)
      : [before];
    const skipIds = new Set(
      linked.filter((item) => trimmedIds.includes(item.id)).map((i) => i.id),
    );
    const cutThroughIds = new Set(
      linked.filter((item) => !skipIds.has(item.id)).map((i) => i.id),
    );
    const oldEnd = before.from + before.durationInFrames;

    if (side === "right") {
      state =
        move < 0
          ? removeTimeRange({
              state,
              start: oldEnd + move,
              end: oldEnd,
              skipIds,
              cutThroughIds,
              absoluteIds,
            })
          : insertTimeGap({
              state,
              at: oldEnd,
              length: move,
              skipIds,
              absoluteIds,
            });
    } else {
      state =
        move > 0
          ? removeTimeRange({
              state,
              start: before.from,
              end: before.from + move,
              skipIds,
              cutThroughIds,
              absoluteIds,
            })
          : insertTimeGap({
              state,
              at: before.from,
              length: -move,
              skipIds,
              absoluteIds,
            });
    }
  }

  return sortTracksByFrom(state);
};

/**
 * Cuts [start, end) out of one main-track clip and closes the gap, for
 * edit-by-text and pause cuts. The clip's own sound is cut with it; linked
 * items after the cut move with their clips, ones wholly inside it go.
 */
export const cutRangeFromClip = ({
  state,
  clipId,
  start,
  end,
}: {
  state: EditorState;
  clipId: string;
  start: number;
  end: number;
}): EditorState => {
  const { items } = state.undoableState;
  const clip = items[clipId];
  if (!clip) {
    return state;
  }

  const from = Math.max(start, clip.from);
  const to = Math.min(end, clip.from + clip.durationInFrames);
  if (to <= from) {
    return state;
  }

  const ownSound = Object.values(items).filter(
    (item) =>
      item.id !== clipId &&
      ((clip.linkId !== undefined && item.linkId === clip.linkId) ||
        (clip.type === "video" &&
          item.type === "audio" &&
          item.from === clip.from &&
          item.durationInFrames === clip.durationInFrames)),
  );

  const cut = removeTimeRange({
    state,
    start: from,
    end: to,
    cutThroughIds: new Set([clipId, ...ownSound.map((item) => item.id)]),
  });

  // The pieces after the cut become a link group of their own, or the clip
  // and sound on both sides of it would select and move as one.
  const afterItems = { ...cut.undoableState.items };
  if (clip.linkId !== undefined) {
    const freshLinkId = generateRandomId();
    for (const item of Object.values(afterItems)) {
      if (item.linkId === clip.linkId && !items[item.id]) {
        afterItems[item.id] = { ...item, linkId: freshLinkId };
      }
    }
  }

  const sorted = sortTracksByFrom({
    ...cut,
    undoableState: { ...cut.undoableState, items: afterItems },
  });
  return {
    ...sorted,
    undoableState: {
      ...sorted.undoableState,
      tracks: removeEmptyTracks(sorted.undoableState.tracks),
    },
  };
};
