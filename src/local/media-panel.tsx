// Left panel: browse folders on disk and add a file to the project at the playhead. Files are
// referenced where they are; nothing is copied or uploaded.
import type { PlayerRef } from "@remotion/player";
import { CornerLeftUp, FileAudio, FileImage, FileVideo, Folder, FolderOpen, Plus } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useDimensions, useFps, useWriteContext } from "@/components/nle-editor/editor/utils/use-context";
import { addLocalMedia } from "./add-local-media";

type Entry = { name: string; path: string; type: "dir" | "media" | "json"; size?: number };
export type Listing = { dir: string; parent: string | null; entries: Entry[] };

const LAST_DIR = "local-editor:last-dir";
const fmtSize = (n = 0) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(0)} MB` : `${Math.round(n / 1e3)} KB`);

export const useListing = (initial?: string | null) => {
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = useCallback(async (dir?: string | null) => {
    const res = await fetch(`/api/fs/list${dir ? `?path=${encodeURIComponent(dir)}` : ""}`);
    if (!res.ok) return setError(await res.text()), false;
    setError(null);
    const l = (await res.json()) as Listing;
    localStorage.setItem(LAST_DIR, l.dir);
    setListing(l);
    return true;
  }, []);
  // A start or remembered folder can stop being openable (a drive unplugged, Settings changed): fall back quietly.
  useEffect(() => {
    void (async () => {
      if (initial && (await open(initial))) return;
      const last = localStorage.getItem(LAST_DIR);
      if (last && (await open(last))) return;
      localStorage.removeItem(LAST_DIR);
      await open(null);
    })();
  }, [open, initial]);
  return { listing, error, open };
};

// The folder being browsed, clipped from the left so the deepest folder stays readable.
export const FolderPath: React.FC<{ dir?: string }> = ({ dir }) => (
  <div className="flex h-5 items-center gap-1.5 text-[11px] text-ink-2" title={dir}>
    <FolderOpen className="size-3.5 shrink-0 text-ink-3" />
    <span className="min-w-0 truncate [direction:rtl]">
      <bdi>{dir ?? "…"}</bdi>
    </span>
  </div>
);

export const ListSkeleton: React.FC = () => (
  <div className="space-y-2 px-3 py-2">
    {[70, 45, 60, 35, 55, 40].map((w, i) => (
      <div key={i} className="le-skeleton h-3" style={{ width: `${w}%` }} />
    ))}
  </div>
);

export const EmptyFolder: React.FC<{ text: string }> = ({ text }) => (
  <div className="px-3 py-8 text-center text-[12px] text-ink-3">{text}</div>
);

const MediaIcon: React.FC<{ name: string }> = ({ name }) => {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const Icon = ["mp3", "wav", "m4a", "aac", "flac", "aif", "aiff", "ogg"].includes(ext)
    ? FileAudio
    : ["jpg", "jpeg", "png", "webp", "gif", "heic", "tif", "tiff"].includes(ext)
      ? FileImage
      : FileVideo;
  return <Icon className="size-3.5 shrink-0 text-ink-3" />;
};

export const Places: React.FC<{ onOpen: (p: string) => void }> = ({ onOpen }) => {
  const [places, setPlaces] = useState<{ name: string; path: string }[]>([]);
  useEffect(() => {
    void fetch("/api/fs/places").then((r) => r.json()).then((j) => setPlaces(j.places));
  }, []);
  return (
    <div className="flex flex-wrap gap-1">
      {places.map((p) => (
        <button key={p.path} onClick={() => onOpen(p.path)} title={p.path} className="le-chip">
          {p.name}
        </button>
      ))}
    </div>
  );
};

export const MediaPanel: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  const { listing, error, open } = useListing();
  const { setState } = useWriteContext();
  const { fps } = useFps();
  const { compositionWidth, compositionHeight } = useDimensions();
  const [busy, setBusy] = useState<string | null>(null);

  const add = async (p: string, audioKind?: "music") => {
    setBusy(p);
    try {
      await addLocalMedia({ filePath: p, setState, playerRef, fps, compositionWidth, compositionHeight, audioKind });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const shown = listing?.entries.filter((e) => e.type !== "json") ?? [];

  return (
    <div className="flex h-full min-h-0 flex-col text-[12px] text-ink">
      <div className="shrink-0 space-y-2 border-b border-app-hairline p-3">
        <Places onOpen={(p) => void open(p)} />
        <FolderPath dir={listing?.dir} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {error && <div className="px-3 py-2 text-red-600">{error}</div>}
        {!listing && !error && <ListSkeleton />}
        {listing?.parent && (
          <button className="le-row text-ink-2" onClick={() => void open(listing.parent)}>
            <CornerLeftUp className="size-3.5 shrink-0" />
            <span>Parent folder</span>
          </button>
        )}
        {listing && shown.length === 0 && <EmptyFolder text="No folders or media here" />}
        {shown.map((e) =>
          e.type === "dir" ? (
            <button key={e.path} className="le-row" onClick={() => void open(e.path)}>
              <Folder className="size-3.5 shrink-0 text-ink-3" />
              <span className="truncate">{e.name}</span>
            </button>
          ) : (
            <div key={e.path} className="le-row group pr-2" title={e.path}>
              <MediaIcon name={e.name} />
              <span className="min-w-0 flex-1 truncate">{e.name}</span>
              <span className="shrink-0 text-[11px] tabular-nums text-ink-3 group-hover:hidden">{fmtSize(e.size)}</span>
              <button
                disabled={busy === e.path}
                onClick={() => void add(e.path)}
                className="hidden h-5 shrink-0 items-center gap-1 rounded-app bg-app-raised px-1.5 text-[11px] font-medium text-white hover:bg-app-accent disabled:opacity-50 group-hover:flex"
                title="Add at the playhead"
              >
                <Plus className="size-3" />
                {busy === e.path ? "Adding…" : "Add"}
              </button>
            </div>
          ),
        )}
      </div>
    </div>
  );
};
