import { describe, expect, it } from "vitest";
import type { CaptionAsset } from "../../assets/assets";
import { deleteClips } from "../../state/actions/delete-clips";
import type { EditorState } from "../../state/types";
import { getLinkage } from "../../utils/linking";
import { FPS, makeState, makeVideoItem, w } from "./fixtures";

// Captions follow the speech: a whole-video caption item, or any caption with "Keep with A-roll" off, still
// loses the words of a deleted A-roll clip and moves the later ones up. Other overlays keep the toggle's rule.

const A = makeVideoItem({ id: "a", from: 0, durationInFrames: 90, videoStartFromInSeconds: 0 });
const B = makeVideoItem({ id: "b", from: 90, durationInFrames: 90, videoStartFromInSeconds: 3 });
const C = makeVideoItem({ id: "c", from: 180, durationInFrames: 90, videoStartFromInSeconds: 6 });

const words: CaptionAsset = {
  type: "caption",
  id: "cap-asset",
  filename: "captions.json",
  size: 1,
  remoteUrl: null,
  remoteFileKey: null,
  mimeType: "application/json",
  captions: [w("one", 500, 1000), w("two", 3500, 4000), w("three", 6500, 7000)],
};

const withOverlays = (linkage: boolean, extra: Record<string, unknown>[]): EditorState => {
  const s = makeState([A, B, C]);
  const items = { ...s.undoableState.items } as Record<string, unknown>;
  for (const it of extra) items[it.id as string] = it;
  return {
    ...s,
    isLinkageEnabled: linkage,
    undoableState: {
      ...s.undoableState,
      assets: { ...s.undoableState.assets, [words.id]: words },
      items: items as EditorState["undoableState"]["items"],
      tracks: [{ id: "over", kind: "overlay", hidden: false, muted: false, items: extra.map((x) => x.id as string) }, ...s.undoableState.tracks],
    },
  };
};

const wholeCaptions = { id: "caps", type: "captions", from: 0, durationInFrames: 270, assetId: words.id, captionStartInSeconds: 0 };
const title = { id: "title", type: "text", from: 100, durationInFrames: 30 };

const textOf = (s: EditorState, id: string) => {
  const item = s.undoableState.items[id] as unknown as { assetId: string } | undefined;
  return item ? (s.undoableState.assets[item.assetId] as CaptionAsset).captions.map((c) => c.text) : null;
};

describe("captions follow speech", () => {
  it("a whole-video caption item is never a bed, nor tied to the clip under its start", () => {
    const link = getLinkage(withOverlays(true, [wholeCaptions]));
    expect(link.absoluteIds.has("caps")).toBe(false);
    expect(link.parentOf.has("caps")).toBe(false);
  });

  it("with Keep with A-roll off, captions still follow while other overlays stay put", () => {
    const link = getLinkage(withOverlays(false, [{ ...wholeCaptions, id: "page", durationInFrames: 60, from: 100 }, title]));
    expect(link.absoluteIds.has("page")).toBe(false);
    expect(link.parentOf.get("page")).toBe("b");
    expect(link.absoluteIds.has("title")).toBe(true);
  });

  it("a caption flagged unlinked keeps its own clock", () => {
    const link = getLinkage(withOverlays(true, [{ ...wholeCaptions, unlinked: true }]));
    expect(link.absoluteIds.has("caps")).toBe(true);
  });

  it.each([true, false])("deleting the middle clip takes its words out of a whole-video caption item (Keep with A-roll %s)", (linkage) => {
    const next = deleteClips(withOverlays(linkage, [wholeCaptions]), ["b"]);
    expect(textOf(next, "caps")).toEqual(["one", "three"]);
    const caps = next.undoableState.items.caps;
    expect(caps.durationInFrames).toBe(180);
    const three = (next.undoableState.assets[(caps as unknown as { assetId: string }).assetId] as CaptionAsset).captions[1];
    expect(three.startMs).toBe(6500 - (90 / FPS) * 1000);
  });
});
