// The Library's folder browser: footage, the B-roll favorites and the other shelves, browsed as folders.
// A shoot's selects (Connie/selects.json) sit inside its folder. Nothing here moves or changes a file.
import { ChevronRight, FileJson, Folder, Music, Scissors } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ListSkeleton, useListing, type Listing } from "./media-panel";
import { fileThumb, go, mediaUrl, projectsApi, timelineUrl } from "./projects/api";
import { SelectsSection } from "./selects-section";
import { EmptyState } from "./ui/empty-state";
import { isPicture, isSound, Lightbox } from "./ui/lightbox";

export const assetsUrl = (dir?: string | null, selects?: boolean) => `/?home=library${dir ? `&dir=${encodeURIComponent(dir)}` : ""}${selects ? "&selects=1" : ""}`;
const PAGE = 120;

export const FolderTile: React.FC<{ name: string; sub?: string; icon?: React.ComponentType<{ className?: string }>; title?: string; onClick: () => void }> = ({ name, sub, icon: Icon = Folder, title, onClick }) => (
  <button onClick={onClick} title={title} className="flex h-14 min-w-0 items-center gap-3 rounded-app-card border border-app-hairline bg-app-surface px-3 text-left transition-colors hover:border-app-hairline-strong hover:bg-app-raised">
    <Icon className="size-4 shrink-0 text-app-accent" />
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[13px] font-medium text-ink">{name}</span>
      {sub && <span className="block truncate text-[11px] text-ink-2">{sub}</span>}
    </span>
  </button>
);
export const TILES = "grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5";

// One folder's listing, shared by the tree counts and the folder covers; a folder read once is not read again.
const lists = new Map<string, Promise<Listing | null>>();
export const listOf = (dir: string) => {
  if (!lists.has(dir)) lists.set(dir, fetch(`/api/fs/list?path=${encodeURIComponent(dir)}`).then((r) => (r.ok ? (r.json() as Promise<Listing>) : null)).catch(() => null));
  return lists.get(dir)!;
};
const mediaIn = (l: Listing | null) => (l?.entries ?? []).filter((e) => e.type === "media");
// Clips in a folder and its sub-folders one level down, as the prototype's tree and folder tiles count them.
export const useClipCount = (dirs: (string | null | undefined)[]) => {
  const [n, setN] = useState<number | null>(null);
  const key = dirs.filter(Boolean).join("\n");
  useEffect(() => {
    if (!key) return setN(null);
    let live = true;
    void Promise.all(
      key.split("\n").map(async (d) => {
        const l = await listOf(d);
        const subs = await Promise.all((l?.entries ?? []).filter((e) => e.type === "dir").map((e) => listOf(e.path)));
        return mediaIn(l).length + subs.reduce((s, x) => s + mediaIn(x).length, 0);
      }),
    ).then((c) => live && setN(c.reduce((a, b) => a + b, 0)));
    return () => void (live = false);
  }, [key]);
  return n;
};
const clips = (n: number | null) => (n === null ? "" : `${n} clip${n === 1 ? "" : "s"}`);

// The prototype's folder tile: a 2×2 cover of the first pictures inside (one fills it when there are fewer, or
// when single, as for project folders), then name and count.
export const FolderCard: React.FC<{ dir: string; name?: string; meta?: string; icon?: React.ComponentType<{ className?: string }>; cover?: boolean; single?: boolean; onClick?: () => void }> = ({ dir, name, meta, icon: Icon = Folder, cover = true, single, onClick }) => {
  const [pics, setPics] = useState<string[] | null>(null);
  const n = useClipCount(meta === undefined ? [dir] : []);
  useEffect(() => {
    if (!cover) return;
    let live = true;
    void (async () => {
      const l = await listOf(dir);
      let m = mediaIn(l).filter((e) => !isSound(e.name));
      if (!m.length) for (const d of (l?.entries ?? []).filter((e) => e.type === "dir").slice(0, 4)) m = m.concat(mediaIn(await listOf(d.path)).filter((e) => !isSound(e.name)));
      if (live) setPics(m.slice(0, single ? 1 : 4).map((e) => fileThumb(e.path, isPicture(e.name) ? 0 : 1)));
    })();
    return () => void (live = false);
  }, [dir, cover, single]);
  return (
    <button className="lb-folder" title={dir} onClick={onClick ?? (() => go(assetsUrl(dir)))}>
      <div className="cov">
        {pics?.length ? (pics.length < 4 ? <i className="one" style={{ backgroundImage: `url("${pics[0]}")` }} /> : pics.map((p) => <i key={p} style={{ backgroundImage: `url("${p}")` }} />)) : <i className="one ico"><Icon className="size-5" /></i>}
      </div>
      <div className="nm">{name ?? nameOf(dir)}</div>
      <div className="meta">{meta ?? clips(n)}</div>
    </button>
  );
};
const nameOf = (p: string) => p.split("/").filter(Boolean).pop() || p;

// The prototype's asset card: picture (or a note for a sound), name, one quiet line. A video plays muted on hover.
export const AssetCard: React.FC<{ path: string; name: string; meta?: string; at?: number; onOpen: () => void }> = ({ path, name, meta, at, onOpen }) => {
  const vid = useRef<HTMLVideoElement>(null);
  const [hover, setHover] = useState(false);
  const sound = isSound(name), pic = isPicture(name);
  useEffect(() => {
    if (hover) void vid.current?.play().catch(() => {});
    else vid.current?.pause();
  }, [hover]);
  return (
    <button className="lb-card" title={path} onClick={onOpen} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className={`pic ${sound ? "ico" : ""}`} style={{ aspectRatio: sound ? "16/9" : "4/3", backgroundImage: sound ? undefined : `url("${fileThumb(path, pic ? 0 : (at ?? 1))}")` }}>
        {sound && <Music className="size-5" />}
        {hover && !sound && !pic && <video ref={vid} src={mediaUrl(path)} muted loop playsInline preload="auto" />}
        <span className="tplay">
          <svg viewBox="0 0 24 24">
            <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
          </svg>
          {sound ? "Listen" : pic ? "Open" : "Play"}
        </span>
      </div>
      <div className="nm">{name}</div>
      {meta && <div className="meta">{meta}</div>}
    </button>
  );
};

const Crumbs: React.FC<{ dir: string; last?: string }> = ({ dir, last }) => {
  // Long paths keep their last four folders; every one shown can be clicked.
  const parts = dir.split("/").filter(Boolean);
  const shown = parts.map((name, i) => ({ name, path: `/${parts.slice(0, i + 1).join("/")}` })).filter((p) => p.path !== "/Volumes" && p.path !== "/Users").slice(-4);
  const link = "max-w-[220px] truncate rounded-app px-1 hover:text-ink";
  return (
    <nav className="flex min-w-0 flex-wrap items-center gap-1 text-[13px] text-ink-2" aria-label="Folder">
      <button className={link} onClick={() => go("/?home=library")}>Library</button>
      {shown.map((c, i) => (
        <React.Fragment key={c.path}>
          <ChevronRight className="size-3.5 shrink-0 text-ink-3" />
          <button className={`${link} ${!last && i === shown.length - 1 ? "font-semibold text-ink" : ""}`} onClick={() => go(assetsUrl(c.path))} title={c.path}>{c.name}</button>
        </React.Fragment>
      ))}
      {last && (
        <>
          <ChevronRight className="size-3.5 shrink-0 text-ink-3" />
          <span className="px-1 font-semibold text-ink">{last}</span>
        </>
      )}
    </nav>
  );
};

export const Selects: React.FC<{ dir: string }> = ({ dir }) => (
  <div className="w-full min-w-0 space-y-4 pb-10">
    <Crumbs dir={dir} last="Selects" />
    <SelectsSection folder={dir} />
  </div>
);

// bare: the shelf above already names the folder, so no heading of its own.
export const Browse: React.FC<{ dir: string; bare?: boolean }> = ({ dir, bare }) => {
  const { listing, error } = useListing(dir);
  const [count, setCount] = useState<number | null>(null);
  const q = "";
  const [limit, setLimit] = useState(PAGE);
  const [playing, setPlaying] = useState<string | null>(null);
  const here = listing?.dir === dir ? listing : null;
  useEffect(() => {
    void fetch(`/api/selects/count?path=${encodeURIComponent(dir)}`).then((r) => (r.ok ? r.json() : { count: null })).then((j) => setCount(j.count)).catch(() => {});
  }, [dir]);
  const { dirs, media, files } = useMemo(() => {
    const hit = (here?.entries ?? []).filter((e) => e.name.toLowerCase().includes(q.trim().toLowerCase()));
    return { dirs: hit.filter((e) => e.type === "dir"), media: hit.filter((e) => e.type === "media"), files: hit.filter((e) => e.type === "json") };
  }, [here, q]);

  // A timeline file has `state`; a remotion-drafts draft has `sources` and is converted on open.
  const openJson = async (p: string) => {
    try {
      if (p.endsWith(".editor.json")) return void (location.href = timelineUrl(p));
      const j = await fetch(mediaUrl(p)).then((r) => r.json());
      if (j.state) return void (location.href = timelineUrl(p));
      if (j.sources && j.tracks) return void (location.href = timelineUrl((await projectsApi.importDraft(p)).path));
      toast.error("This isn't a timeline the editor can open");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const up = here?.parent && !["/", "/Volumes", "/Users"].includes(here.parent) ? here.parent : null;
  return (
    <section className="w-full min-w-0 space-y-5 pb-10">
      {!bare && <div className="lb-h2">
        <h2>{nameOf(dir)}</h2>
        <p className="lb-p">
          {clips(here ? media.length : null)}
          {up && (
            <>
              {here ? " · in " : "In "}
              <button className="underline-offset-2 hover:text-ink hover:underline" onClick={() => go(assetsUrl(up))} title={up}>{nameOf(up)}</button>
            </>
          )}
        </p>
      </div>}
      {error && <EmptyState title="Can't open this folder" text={error} action={{ label: "Back to Library", onClick: () => go("/?home=library") }} />}
      {!here && !error && <ListSkeleton />}
      {here && (dirs.length > 0 || count !== null) && (
        <div className="lb-folders">
          {count !== null && <FolderCard dir={dir} name="Selects" icon={Scissors} cover={false} meta={count === 0 ? "Not scanned yet" : `${count} picked moment${count === 1 ? "" : "s"}`} onClick={() => go(assetsUrl(dir, true))} />}
          {dirs.map((d) => <FolderCard key={d.path} dir={d.path} cover={dirs.length <= 24} />)}
        </div>
      )}
      {media.length > 0 && (
        <div className="lb-grid">
          {media.slice(0, limit).map((m) => (
            <AssetCard key={m.path} path={m.path} name={m.name} onOpen={() => setPlaying(m.path)} />
          ))}
        </div>
      )}
      {media.length > limit && <button className="le-btn h-8" onClick={() => setLimit((l) => l + PAGE)}>Show more ({media.length - limit} left)</button>}
      {files.length > 0 && (
        <div>
          <div className="res-h">Timelines and data files</div>
          <div className="-mx-3">
            {files.map((f) => (
              <button key={f.path} className="le-row h-8" onClick={() => void openJson(f.path)} title={f.path}>
                <FileJson className={`size-3.5 shrink-0 ${f.name.endsWith(".editor.json") ? "text-app-accent" : "text-ink-3"}`} />
                <span className="truncate">{f.name.replace(/\.editor\.json$/, "")}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {here && !dirs.length && !media.length && !files.length && count === null && <EmptyState compact title="This folder is empty" />}
      {playing && <Lightbox file={playing} onClose={() => setPlaying(null)} />}
    </section>
  );
};
