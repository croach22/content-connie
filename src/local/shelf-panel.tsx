// The editor's Graphics, Sounds and Brand tools: one Library shelf (folders set in Settings).
// What this video already uses comes first, marked; "Use here" adds a file at the playhead.
// Sounds never preview out loud here: they're named and placed, and heard by playing the timeline.
import type { PlayerRef } from "@remotion/player";
import { AudioLines, Check, Plus, Search } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAllItems, useAssets, useDimensions, useFps, useWriteContext } from "@/components/nle-editor/editor/utils/use-context";
import { addLocalMedia } from "./add-local-media";
import { fileThumb } from "./projects/api";
import { Thumb } from "./thumb";
import { isPicture, isSound } from "./ui/lightbox";

export type ShelfKind = "pictures" | "sounds" | "brand";
type File = { path: string; name: string; folder: string };
const NAMES: Record<ShelfKind, string> = { pictures: "Pictures & memes", sounds: "Sound effects and Music", brand: "Brand assets" };

export const ShelfPanel: React.FC<{ kind: ShelfKind; playerRef: React.RefObject<PlayerRef | null> }> = ({ kind, playerRef }) => {
  const [data, setData] = useState<{ set: boolean; roots: string[]; files: File[] } | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const { assets } = useAssets();
  const { items } = useAllItems();
  const { setState } = useWriteContext();
  const { fps } = useFps();
  const { compositionWidth, compositionHeight } = useDimensions();

  useEffect(() => {
    setData(null);
    void fetch(`/api/catalog/shelf?kind=${kind}`).then((r) => r.json()).then(setData).catch(() => setData({ set: false, roots: [], files: [] }));
  }, [kind]);

  // Files any item on the timeline plays: Connie's picks and anything added by hand.
  const used = useMemo(() => {
    const ids = new Set(Object.values(items).map((i) => ("assetId" in i ? (i.assetId as string) : null)));
    return new Set(Object.values(assets).filter((a) => ids.has(a.id) && "path" in a).map((a) => (a as { path: string }).path));
  }, [items, assets]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (f: File) => (kind === "sounds" ? isSound(f.name) : isPicture(f.name) || !isSound(f.name));
    const hits = (data?.files ?? []).filter((f) => fits(f) && words.every((w) => `${f.folder} ${f.name}`.toLowerCase().includes(w)));
    return [...hits.filter((f) => used.has(f.path)), ...hits.filter((f) => !used.has(f.path))];
  }, [data, q, used, kind]);

  const use = async (f: File) => {
    setBusy(f.path);
    try {
      const music = data?.roots.length === 2 && f.path.startsWith(data.roots[1] + "/");
      await addLocalMedia({ filePath: f.path, setState, playerRef, fps, compositionWidth, compositionHeight, audioKind: music ? "music" : "sounds" });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!data) return <div className="le-skeleton m-3 h-24" />;
  if (!data.set)
    return (
      <p className="px-4 py-3 text-[13px] text-ink-2">
        No {NAMES[kind].toLowerCase()} folder yet. Pick it in{" "}
        <a href="/?home=settings" target="_blank" rel="noreferrer" className="text-app-accent underline-offset-2 hover:underline">
          Settings
        </a>
        , under Where things live.
      </p>
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <label className="relative mx-3 mb-2 block">
        <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-ink-3" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${NAMES[kind].toLowerCase()}`} aria-label={`Search ${NAMES[kind]}`} className="le-input pl-8" spellCheck={false} />
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {!shown.length && <p className="py-3 text-[13px] text-ink-3">{q ? `Nothing matches “${q}”` : "This folder has nothing to use yet."}</p>}
        <ul className={kind === "sounds" ? "space-y-1" : "grid grid-cols-2 gap-2"}>
          {shown.map((f) => {
            const on = used.has(f.path);
            const button = (
              <button disabled={busy === f.path} onClick={() => void use(f)} className="le-btn h-7 shrink-0 px-2 text-[12px]">
                <Plus className="size-3.5" />
                {busy === f.path ? "Adding…" : "Use here"}
              </button>
            );
            const mark = on && (
              <span className="flex items-center gap-1 text-[11px] font-medium text-app-accent">
                <Check className="size-3" /> In this video
              </span>
            );
            return kind === "sounds" ? (
              <li key={f.path} title={f.path} className="flex items-center gap-2.5 rounded-[10px] px-2 py-1.5 hover:bg-app-raised">
                <AudioLines className="size-4 shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] text-ink">{f.name.replace(/\.[^.]+$/, "")}</span>
                  {mark || <span className="block truncate text-[11px] text-ink-3">{f.folder || "Sound effects"}</span>}
                </span>
                {button}
              </li>
            ) : (
              <li key={f.path} title={f.path} className="min-w-0">
                <span className={`relative block aspect-square overflow-hidden rounded-[10px] bg-app-well ${on ? "ring-2 ring-app-accent" : ""}`}>
                  <Thumb src={fileThumb(f.path, 0)} fit="contain" />
                </span>
                <span className="mt-1 block truncate text-[12px] text-ink">{f.name.replace(/\.[^.]+$/, "")}</span>
                {mark}
                <span className="mt-1 block">{button}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
};
