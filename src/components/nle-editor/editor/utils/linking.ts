import { EditorStarterItem } from "../items/item-type";
import { EditorState, TrackType } from "../state/types";
import { isAudioTrack } from "../tracks/track-kinds";
import { generateRandomId } from "./generate-random-id";
import { getMainTrackIndex } from "./magnetic-timeline";

type ItemMap = Record<string, EditorStarterItem>;

/**
 * The given clips plus every clip linked to them, each clip's partners right
 * after it. The first id stays first: the inspector shows that clip.
 */
export const expandToLinked = (items: ItemMap, ids: string[]): string[] => {
  const wanted = new Set<string>();
  for (const id of ids) {
    const linkId = items[id]?.linkId;
    if (linkId) {
      wanted.add(linkId);
    }
  }

  if (wanted.size === 0) {
    return ids;
  }

  const members = new Map<string, string[]>();
  for (const item of Object.values(items)) {
    if (item.linkId && wanted.has(item.linkId)) {
      members.set(item.linkId, [...(members.get(item.linkId) ?? []), item.id]);
    }
  }

  const seen = new Set<string>();
  const expanded: string[] = [];
  const take = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      expanded.push(id);
    }
  };

  for (const id of ids) {
    take(id);
    const linkId = items[id]?.linkId;
    for (const member of linkId ? (members.get(linkId) ?? []) : []) {
      take(member);
    }
  }

  return expanded;
};

/** What a click, marquee or shortcut acts on: the clips and their partners, or just the clips while linked selection is off. */
export const withLinked = (state: EditorState, ids: string[]): string[] =>
  state.isLinkedSelectionEnabled
    ? expandToLinked(state.undoableState.items, ids)
    : ids;

const sharedLinkIdsCache = new WeakMap<ItemMap, Set<string>>();

// Link ids carried by two or more clips. Cached per items object because every
// clip on the timeline asks while it draws.
const getSharedLinkIds = (items: ItemMap): Set<string> => {
  const cached = sharedLinkIdsCache.get(items);
  if (cached) {
    return cached;
  }

  const once = new Set<string>();
  const shared = new Set<string>();
  for (const item of Object.values(items)) {
    if (!item.linkId) {
      continue;
    }
    (once.has(item.linkId) ? shared : once).add(item.linkId);
  }

  sharedLinkIdsCache.set(items, shared);
  return shared;
};

/** True when the clip has at least one partner. A link id left on a single clip counts as unlinked. */
export const isLinked = (items: ItemMap, id: string): boolean => {
  const linkId = items[id]?.linkId;
  return linkId ? getSharedLinkIds(items).has(linkId) : false;
};

const setLinkIds = (
  state: EditorState,
  linkIdOf: Map<string, string | undefined>,
): EditorState => {
  if (linkIdOf.size === 0) {
    return state;
  }

  const items = { ...state.undoableState.items };
  for (const [id, linkId] of linkIdOf) {
    const { linkId: _previous, ...rest } = items[id];
    items[id] = (linkId ? { ...rest, linkId } : rest) as EditorStarterItem;
  }

  return { ...state, undoableState: { ...state.undoableState, items } };
};

/** Makes the clips one link group. They leave whatever groups they were in. */
export const linkItems = (state: EditorState, ids: string[]): EditorState => {
  const members = ids.filter((id) => state.undoableState.items[id]);
  if (members.length < 2) {
    return state;
  }

  const linkId = generateRandomId();
  return setLinkIds(state, new Map(members.map((id) => [id, linkId])));
};

/** Breaks every link group the clips belong to. */
export const unlinkItems = (state: EditorState, ids: string[]): EditorState => {
  const { items } = state.undoableState;
  return setLinkIds(
    state,
    new Map(
      expandToLinked(items, ids)
        .filter((id) => items[id]?.linkId)
        .map((id) => [id, undefined]),
    ),
  );
};

/** Cmd+L: a selection holding linked clips is unlinked, otherwise it becomes one group. */
export const toggleLink = (state: EditorState, ids: string[]): EditorState => {
  const { items } = state.undoableState;
  return ids.some((id) => isLinked(items, id))
    ? unlinkItems(state, ids)
    : linkItems(state, ids);
};

/**
 * Pairs each unlinked picture clip with the unlinked sound clip that starts and
 * ends with it, which is how an imported take arrives on the timeline.
 * Returns clip id -> the new link id; `ids` narrows the search.
 */
export const pairAlignedItems = ({
  items,
  tracks,
  ids,
  newLinkId = generateRandomId,
}: {
  items: ItemMap;
  tracks: TrackType[];
  ids?: string[];
  newLinkId?: () => string;
}): Map<string, string> => {
  const scope = ids ? new Set(ids) : null;
  const inScope = (id: string) =>
    Boolean(items[id]) && !isLinked(items, id) && (!scope || scope.has(id));

  const idsOn = (wanted: (track: TrackType) => boolean) =>
    tracks.filter(wanted).flatMap((track) => track.items.filter(inScope));

  const sounds = idsOn(isAudioTrack);
  const taken = new Set<string>();
  const linkIdOf = new Map<string, string>();

  for (const pictureId of idsOn((track) => !isAudioTrack(track))) {
    const picture = items[pictureId];
    if (picture.type !== "video") {
      continue;
    }

    const soundId = sounds.find(
      (id) =>
        !taken.has(id) &&
        items[id].from === picture.from &&
        items[id].durationInFrames === picture.durationInFrames,
    );
    if (!soundId) {
      continue;
    }

    const linkId = newLinkId();
    taken.add(soundId);
    linkIdOf.set(pictureId, linkId);
    linkIdOf.set(soundId, linkId);
  }

  return linkIdOf;
};

/** Links every picture and sound pair that lines up, on the whole timeline or within `ids`. */
export const linkAlignedItems = (
  state: EditorState,
  ids?: string[],
): EditorState => {
  const { items, tracks } = state.undoableState;
  return setLinkIds(state, pairAlignedItems({ items, tracks, ids }));
};

/**
 * Copies of clips must not stay linked to the originals. Copies that were
 * linked to each other get a link of their own; a lone copy gets none.
 */
export const withFreshLinkIds = <T extends EditorStarterItem>(
  copies: T[],
): T[] => {
  const count = new Map<string, number>();
  for (const copy of copies) {
    if (copy.linkId) {
      count.set(copy.linkId, (count.get(copy.linkId) ?? 0) + 1);
    }
  }

  const fresh = new Map<string, string>();
  return copies.map((copy) => {
    if (!copy.linkId) {
      return copy;
    }

    const { linkId, ...rest } = copy;
    if ((count.get(linkId) ?? 0) < 2) {
      return rest as T;
    }

    if (!fresh.has(linkId)) {
      fresh.set(linkId, generateRandomId());
    }
    return { ...rest, linkId: fresh.get(linkId) } as T;
  });
};

/**
 * Which of the selected clips a trim handle moves. Linked clips trim together
 * only where their edges line up with the grabbed one, so a sound that starts
 * early or runs long keeps its own edge.
 */
export const getTrimSet = ({
  items,
  selectedIds,
  clickedId,
  side,
}: {
  items: ItemMap;
  selectedIds: string[];
  clickedId: string;
  side: "left" | "right";
}): string[] => {
  const clicked = items[clickedId];
  if (!clicked?.linkId) {
    return selectedIds;
  }

  const edge = (item: EditorStarterItem) =>
    side === "left" ? item.from : item.from + item.durationInFrames;

  return selectedIds.filter((id) => {
    const item = items[id];
    return (
      Boolean(item) &&
      (item.linkId !== clicked.linkId || edge(item) === edge(clicked))
    );
  });
};

/**
 * For a drag that includes V1 clips: each other dragged clip that belongs to a
 * dragged V1 clip (same linkId, or its Linkage parent), mapped to that clip.
 * V1 closes up after the drop, so it decides where its followers land.
 */
export const getPrimaryLinkFollowers = ({
  items,
  primaryItemIds,
  draggedIds,
  parentOf,
}: {
  items: ItemMap;
  primaryItemIds: string[];
  draggedIds: string[];
  parentOf?: ReadonlyMap<string, string>;
}): Map<string, string> => {
  const onPrimary = new Set(primaryItemIds);
  const dragged = new Set(draggedIds);
  const leaderOfLink = new Map<string, string>();
  for (const id of draggedIds) {
    const linkId = items[id]?.linkId;
    if (linkId && onPrimary.has(id) && !leaderOfLink.has(linkId)) {
      leaderOfLink.set(linkId, id);
    }
  }

  const followers = new Map<string, string>();
  for (const id of draggedIds) {
    if (onPrimary.has(id)) {
      continue;
    }
    const linkId = items[id]?.linkId;
    const parent = parentOf?.get(id);
    const leader =
      (linkId ? leaderOfLink.get(linkId) : undefined) ??
      (parent && dragged.has(parent) ? parent : undefined);
    if (leader) {
      followers.set(id, leader);
    }
  }

  return followers;
};

export type Linkage = {
  /** Items that keep their own time when main-track clips are edited. */
  absoluteIds: Set<string>;
  /** Linked item -> the main-track clip its start sits over. */
  parentOf: Map<string, string>;
};

const BED_SHARE_OF_MAIN_TRACK = 0.8;

const linkageCache = new WeakMap<
  EditorState["undoableState"],
  { on?: Linkage; off?: Linkage }
>();

/**
 * Linkage: an item on another track belongs to the main-track clip its START
 * sits over and keeps its offset from that clip's start. Every main-track edit
 * (trim, delete, reorder, text cut) reads this, so the rule lives in one place.
 */
export const getLinkage = (state: EditorState): Linkage => {
  const key = state.isLinkageEnabled ? "on" : "off";
  const cached = linkageCache.get(state.undoableState)?.[key];
  if (cached) {
    return cached;
  }

  const { tracks, items } = state.undoableState;
  const mainIds = tracks[getMainTrackIndex(tracks)]?.items ?? [];
  const mainClips = mainIds
    .map((id) => items[id])
    .filter(Boolean)
    .sort((a, b) => a.from - b.from);
  const mainSet = new Set(mainIds);
  const mainLinkIds = new Set(
    mainClips.map((clip) => clip.linkId).filter(Boolean),
  );
  const mainLength = mainClips.reduce(
    (end, clip) => Math.max(end, clip.from + clip.durationInFrames),
    0,
  );

  const all = Object.values(items);
  const linesUp = (a: EditorStarterItem, b: EditorStarterItem) =>
    a.from === b.from && a.durationInFrames === b.durationInFrames;
  // A clip's own sound: same linkId, or cut to exactly the same range.
  const pictureOf = (sound: EditorStarterItem) =>
    all.find(
      (other) =>
        other.id !== sound.id &&
        other.type !== "audio" &&
        ((sound.linkId !== undefined && other.linkId === sound.linkId) ||
          (other.type === "video" && linesUp(other, sound))),
    );

  const absoluteIds = new Set<string>();
  const parentOf = new Map<string, string>();

  for (const item of all) {
    if (mainSet.has(item.id)) {
      continue;
    }
    // The main clip's own sound always goes with it, linkage on or off.
    if (item.linkId && mainLinkIds.has(item.linkId)) {
      continue;
    }
    const picture = item.type === "audio" ? pictureOf(item) : undefined;
    if (picture && mainSet.has(picture.id)) {
      continue;
    }

    // Beds keep their own clock: sound with no picture of its own (music,
    // voiceover), and anything flagged unlinked. Connie's sound effects
    // (sfx-*, tools/graphics/memes.py) each sit on a spoken word, so they follow.
    // Captions follow speech whatever the toggle says; only one flagged unlinked keeps its own clock.
    const speech = item.type === "captions";
    if (
      (!state.isLinkageEnabled && !speech) ||
      item.unlinked ||
      (item.type === "audio" && !picture && !item.id.startsWith("sfx-"))
    ) {
      absoluteIds.add(item.id);
      continue;
    }

    const parent = mainClips.find(
      (clip) =>
        item.from >= clip.from && item.from < clip.from + clip.durationInFrames,
    );
    if (!parent) {
      continue;
    }

    // Also a bed: covers most of the main track (a logo, a full-length
    // overlay) and runs well past its own clip. Shorter items always follow,
    // however short the clip under their start is.
    const overhang =
      item.from +
      item.durationInFrames -
      (parent.from + parent.durationInFrames);
    // A whole-video caption item is never a bed: a cut still takes its words
    // out (removeTimeRange). It just isn't tied to the clip under its start.
    if (
      item.durationInFrames >= mainLength * BED_SHARE_OF_MAIN_TRACK &&
      overhang > parent.durationInFrames
    ) {
      if (!speech) absoluteIds.add(item.id);
      continue;
    }

    parentOf.set(item.id, parent.id);
  }

  const linkage = { absoluteIds, parentOf };
  linkageCache.set(state.undoableState, {
    ...linkageCache.get(state.undoableState),
    [key]: linkage,
  });
  return linkage;
};

/** The items linked to any of the given main-track clips, in no fixed order. */
export const getLinkedFollowerIds = (
  state: EditorState,
  clipIds: string[],
): string[] => {
  const wanted = new Set(clipIds);
  const followers: string[] = [];
  for (const [itemId, clipId] of getLinkage(state).parentOf) {
    if (wanted.has(clipId)) {
      followers.push(itemId);
    }
  }
  return followers;
};

/**
 * The item-to-clip link to draw: only for a single selected item that follows
 * a main-track clip. A clip's own followers are not drawn, since one A-roll
 * clip can carry every caption above it.
 */
export const getLinkageTie = (
  state: EditorState,
): { itemId: string; clipId: string } | null => {
  if (!state.isLinkageEnabled || state.selectedItems.length !== 1) {
    return null;
  }
  const [itemId] = state.selectedItems;
  const clipId = getLinkage(state).parentOf.get(itemId);
  return clipId ? { itemId, clipId } : null;
};

/** Sets or clears the per-item opt-out from Linkage. The flag is saved with the project. */
export const setItemsUnlinked = (
  state: EditorState,
  ids: string[],
  unlinked: boolean,
): EditorState => {
  const items = { ...state.undoableState.items };
  let changed = false;
  for (const id of ids) {
    const item = items[id];
    if (!item || Boolean(item.unlinked) === unlinked) {
      continue;
    }
    const { unlinked: _previous, ...rest } = item;
    items[id] = (unlinked ? { ...rest, unlinked: true } : rest) as EditorStarterItem;
    changed = true;
  }
  return changed
    ? { ...state, undoableState: { ...state.undoableState, items } }
    : state;
};
