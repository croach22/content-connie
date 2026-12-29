// Media tab: browse or search the project's footage folder or the B-roll
// library (folders with subfolders, plus the ledgers). Clicking a clip adds it at the playhead;
// a ledger clip brings its clean range, a transcript hit starts where the words are said.
import type { PlayerRef } from "@remotion/player";
import { AudioLines, ChevronLeft, Folder, FolderPlus, Library, Loader2, Search, SearchX, X } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useDimensions, useFps, useWriteContext } from "@/components/nle-editor/editor/utils/use-context";
import { addLocalMedia } from "./add-local-media";
import { getProjectPath } from "./project-api";
import { Thumb } from "./thumb";

type Scope = "project" | "library";
type Clip = { path: string; name: string; folder: string; desc?: string; tags?: string[]; clean?: [number, number]; dur?: number; at?: number; quote?: string; exists?: boolean };
type Browse = { roots: string[]; dir: string | null; root: string | null; parent?: string | null; folders: { name: string; path: string; count: number }[]; files: Clip[] };

const STORE = "local-editor:media-scope";
const thumb = (c: Clip) => `/api/thumb?path=${encodeURIComponent(c.path)}&t=${((c.at ?? c.clean?.[0] ?? 0) + 0.5).toFixed(2)}`;
const isAudio = (name: string) => /\.(m4a|wav|mp3|aac|aif|aiff|flac)$/i.test(name);
const api = (route: string, params: Record<string, string | undefined>) =>
  `/api/catalog/${route}?${new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => e[1] != null))}`;

// Skeleton grid with a status line. Past 1.5 s it explains the wait: the first look at a drive
// lists every folder on it, later ones come from a cache.
const Loading: React.FC<{ text: string }> = ({ text }) => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 1500);
    return () => clearTimeout(t);
  }, []);
  return (
    <div>
      <div className="flex items-start gap-2 px-3 pt-3 text-[11px] text-ink-2">
        <Loader2 className="mt-px size-3.5 shrink-0 animate-spin text-app-accent" />
        <span>
          {text}
          {slow && <span className="block text-ink-3">Reading the folders on this drive. The first time takes a few seconds; after that it's quick.</span>}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 p-3">{[0, 1, 2, 3].map((i) => <div key={i} className="le-skeleton aspect-[4/3] rounded-app-card" />)}</div>
    </div>
  );
};

const ClipCard: React.FC<{ clip: Clip; busy: boolean; onAdd: () => void }> = ({ clip, busy, onAdd }) => {
  const length = clip.clean ? clip.clean[1] - clip.clean[0] : undefined;
  return (
    <button
      disabled={clip.exists === false || busy}
      onClick={onAdd}
      title={`${clip.desc ? clip.desc + "\n" : ""}${clip.path}${clip.exists === false ? "\nFile not found (drive unplugged?)" : "\nClick to add at the playhead"}`}
      className="group overflow-hidden rounded-app-card border border-app-hairline bg-app-surface text-left transition-colors hover:border-app-hairline-strong hover:bg-app-raised disabled:opacity-40"
    >
      <div className="relative aspect-video bg-app-well">
        {clip.exists !== false && !isAudio(clip.name) && <Thumb src={thumb(clip)} />}
        {/* Audio has no picture; an icon so the box doesn't read as a thumbnail still loading. */}
        {isAudio(clip.name) && (
          <span className="absolute inset-0 grid place-items-center text-ink-3">
            <AudioLines className="size-6" />
          </span>
        )}
        {length != null && (
          <span className="absolute bottom-1 right-1 rounded-app bg-black/70 px-1 text-[11px] font-medium leading-4 tabular-nums text-white">{length.toFixed(1)}s</span>
        )}
        {busy && <span className="absolute inset-0 grid place-items-center bg-black/60 text-[11px] font-medium text-white">Adding…</span>}
      </div>
      <div className="space-y-1 p-2">
        <div className="line-clamp-2 text-[12px] leading-4 text-ink">{clip.quote ? `“…${clip.quote}…”` : clip.desc || clip.name}</div>
        <div className="truncate text-[11px] leading-4 text-ink-3">
          {clip.tags?.length ? clip.tags.join(" · ") : clip.quote ? `${clip.name} · ${clip.at!.toFixed(1)}s` : clip.folder || " "}
        </div>
      </div>
    </button>
  );
};

const LibraryFolders: React.FC<{ onChange: () => void }> = ({ onChange }) => {
  const [folders, setFolders] = useState<string[]>([]);
  const load = useCallback(() => void fetch("/api/library").then((r) => r.json()).then((j) => setFolders(j.folders)), []);
  useEffect(load, [load]);
  const save = async (next: string[]) => {
    const j = await fetch("/api/library", { method: "PUT", body: JSON.stringify({ folders: next }) }).then((r) => r.json());
    setFolders(j.folders);
    onChange();
  };
  // The Files tab remembers the last folder it showed; that is the one offered here.
  const current = localStorage.getItem("local-editor:last-dir");
  return (
    <div className="space-y-1 border-b border-app-hairline px-3 py-2">
      {folders.map((f) => (
        <div key={f} className="flex h-6 items-center gap-2 text-[11px] text-ink-2" title={f}>
          <Library className="size-3 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{f.replace(/^\/Volumes\//, "")}</span>
          <button onClick={() => void save(folders.filter((x) => x !== f))} className="le-btn-ghost h-5 px-1" title="Remove from library">
            <X className="size-3" />
          </button>
        </div>
      ))}
      {current && !folders.includes(current) && (
        <button onClick={() => void save([...folders, current])} className="le-btn-ghost h-6 w-full justify-start gap-1.5 px-1 text-[11px]" title={current}>
          <FolderPlus className="size-3" />
          <span className="truncate">Add “{current.split("/").pop()}” from Files</span>
        </button>
      )}
    </div>
  );
};

export const MediaTab: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  const project = getProjectPath() ?? "";
  const [scope, setScope] = useState<Scope>(() => (localStorage.getItem(STORE) as Scope) ?? "project");
  const [dir, setDir] = useState<string | undefined>();
  const [q, setQ] = useState("");
  const [view, setView] = useState<Browse | null>(null);
  const [results, setResults] = useState<Clip[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const { setState } = useWriteContext();
  const { fps } = useFps();
  const { compositionWidth, compositionHeight } = useDimensions();

  const pickScope = (s: Scope) => {
    setScope(s);
    setDir(undefined);
    localStorage.setItem(STORE, s);
  };

  useEffect(() => {
    setView(null);
    void fetch(api("browse", { scope, project, dir }))
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(await r.text()))))
      .then(setView)
      .catch((e) => toast.error(e.message));
  }, [scope, project, dir, reload]);

  // Old results stay up while a new search runs; the spinner in the box says it is working.
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (!q.trim()) return setResults(null), setSearching(false);
    let live = true;
    setSearching(true);
    const t = setTimeout(
      () =>
        void fetch(api("search", { scope, project, q }))
          .then((r) => r.json())
          .then((j) => live && setResults(j.results))
          .finally(() => live && setSearching(false)),
      200,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, scope, project, reload]);

  const add = async (c: Clip) => {
    setBusy(c.path);
    try {
      const startSec = c.at != null ? Math.max(0, c.at - 0.3) : c.clean?.[0] ?? 0;
      const durationSec = c.at != null ? 8 : c.clean ? c.clean[1] - c.clean[0] : undefined;
      await addLocalMedia({ filePath: c.path, setState, playerRef, fps, compositionWidth, compositionHeight, startSec, durationSec, cover: c.at == null });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const crumbs = view?.root && view.dir ? [view.root.split("/").pop()!, ...view.dir.slice(view.root.length).split("/").filter(Boolean)] : [];
  const grid = (clips: Clip[]) => (
    <div className="grid auto-rows-min grid-cols-2 gap-2 p-3">
      {clips.map((c) => (
        <ClipCard key={c.path + (c.at ?? "")} clip={c} busy={busy === c.path} onAdd={() => void add(c)} />
      ))}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2 border-b border-app-hairline p-3">
        <div className="grid grid-cols-2 gap-1 rounded-app bg-app-well p-0.5">
          {(["project", "library"] as const).map((s) => (
            <button
              key={s}
              onClick={() => pickScope(s)}
              aria-pressed={scope === s}
              className={`h-6 rounded-[3px] text-[11px] font-medium transition-colors ${scope === s ? "bg-app-raised text-ink" : "text-ink-2 hover:text-ink"}`}
            >
              {s === "project" ? "Project" : "Library"}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={scope === "project" ? "Search this footage: files, folders, what's said" : "Search B-roll: golden hour, shoes, team…"}
            className="le-input pl-8 pr-8"
          />
          {searching && results != null && <Loader2 className="absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 animate-spin text-app-accent" />}
        </div>
      </div>
      {scope === "library" && !q && <LibraryFolders onChange={() => setReload((n) => n + 1)} />}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {q.trim() ? (
          results == null ? (
            <Loading text="Searching…" />
          ) : results.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <SearchX className="size-5 text-ink-3" />
              <div className="text-[12px] text-ink-2">No clips match “{q}”</div>
            </div>
          ) : (
            <>
              <div className="px-3 pt-2 text-[11px] text-ink-3">{results.length} clips</div>
              {grid(results)}
            </>
          )
        ) : !view ? (
          <Loading text="Loading folder…" />
        ) : (
          <>
            {view.parent != null && (
              <div className="flex h-8 items-center gap-1 px-2 text-[11px] text-ink-2">
                <button onClick={() => setDir(view.parent || undefined)} className="le-btn-ghost h-6 px-1" title="Up one folder">
                  <ChevronLeft className="size-3.5" />
                </button>
                <span className="truncate">{crumbs.join(" / ")}</span>
              </div>
            )}
            {view.folders.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5 px-3 pt-2">
                {view.folders.map((f) => (
                  <button key={f.path} onClick={() => setDir(f.path)} className="le-row h-9 gap-2 rounded-app border border-app-hairline bg-app-surface px-2 text-left" title={f.path}>
                    <Folder className="size-3.5 shrink-0 text-ink-2" />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{f.name}</span>
                    <span className="text-[11px] tabular-nums text-ink-3">{f.count}</span>
                  </button>
                ))}
              </div>
            )}
            {view.files.length > 0 && grid(view.files)}
            {view.folders.length === 0 && view.files.length === 0 && (
              <div className="px-6 py-10 text-center text-[12px] text-ink-3">
                {scope === "library" ? "Add a B-roll folder to the library to search it." : "No media in this folder."}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
