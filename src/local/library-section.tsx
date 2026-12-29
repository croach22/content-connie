// Library, as the design prototype draws it: one per person, built from folders. Reusable shelves on the left (B-roll favorites and its
// sub-folders, Music, Sound effects, Pictures & memes, Brand assets), then each project's footage folder and
// the drives. Shelf folders are set in Settings, and the packs' own banks join their shelf; nothing here moves
// or changes a file.
import { ChevronRight, FolderPlus, HardDrive } from "lucide-react";
import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { AssetCard, assetsUrl, Browse, FolderCard, Selects, useClipCount } from "./assets-section";
import { ListSkeleton, useListing } from "./media-panel";
import { fileThumb, go, projectsApi } from "./projects/api";
import { FolderIcon, SearchIcon } from "./proto-icons";
import { Lightbox } from "./ui/lightbox";
import { EmptyState } from "./ui/empty-state";

type Shelf = "broll" | "music" | "sfx" | "pictures" | "brand" | "projects" | "drives";
type PackShelf = { pack: string; shelf: "sfx" | "pictures" | "brand"; dir: string };
type Places = { broll: string[]; music: string | null; sfx: string | null; pictures: string | null; brand: string | null; packs: PackShelf[]; drives: { name: string; path: string }[] };
type PackInfo = { id: string; client: string | null; shelves: Record<PackShelf["shelf"], string[]> };

const SHELVES: { id: Exclude<Shelf, "projects" | "drives">; label: string; key: "broll" | "music" | "sfx" | "pictures" | "brand"; line: string }[] = [
  { id: "broll", label: "B-roll favorites", key: "broll", line: "Organize your favorite assets to reuse for trending videos." },
  { id: "music", label: "Music", key: "music", line: "Songs to cut to." },
  { id: "sfx", label: "Sound effects", key: "sfx", line: "Hits, whooshes and cheers that land on a cut." },
  { id: "pictures", label: "Pictures & memes", key: "pictures", line: "Reaction memes and pictures of the things people mention." },
  { id: "brand", label: "Brand assets", key: "brand", line: "Logos and badges for each account you make videos for." },
];
const Head: React.FC<{ h: string; p?: React.ReactNode }> = ({ h, p }) => (
  <div className="lb-h2">
    <h2>{h}</h2>
    {p && <p className="lb-p">{p}</p>}
  </div>
);
const shelfUrl = (s: Shelf) => `/?home=library&shelf=${s}`;
const under = (dir: string, root: string) => dir === root || dir.startsWith(root + "/");

const usePlaces = () => {
  const [places, setPlaces] = useState<Places | null>(null);
  const load = () =>
    Promise.all([
      fetch("/api/library").then((r) => r.json()),
      fetch("/api/config").then((r) => r.json()),
      fetch("/api/packs").then((r) => r.json()).catch(() => ({ packs: [] })),
      fetch("/api/fs/places").then((r) => r.json()).catch(() => ({ places: [] })),
    ])
      .then(([lib, { config: c }, { packs }, { places: drives }]) =>
        setPlaces({
          broll: lib.folders,
          music: c.musicDir,
          sfx: c.sfxDir,
          pictures: c.picturesDir,
          brand: c.brandDir,
          packs: (packs as PackInfo[]).flatMap((p) => (["sfx", "pictures", "brand"] as const).flatMap((shelf) => (p.shelves?.[shelf] ?? []).map((dir) => ({ pack: p.client ?? p.id, shelf, dir })))),
          drives,
        }),
      )
      .catch(() => setPlaces({ broll: [], music: null, sfx: null, pictures: null, brand: null, packs: [], drives: [] }));
  useEffect(() => void load(), []);
  return { places, reload: load };
};

// A line of the left tree: folder icon, name and, once counted, how many clips are inside.
const Row: React.FC<{ label: string; on: boolean; indent?: boolean; onClick: () => void; title?: string; n?: number | null }> = ({ label, on, indent, onClick, title, n }) => (
  <button onClick={onClick} title={title} className={`ti w-full text-left ${on ? "on" : ""} ${indent ? "sub" : ""}`}>
    <FolderIcon />
    <span className="truncate">{label}</span>
    <span className="n">{n ?? ""}</span>
  </button>
);
const CountedRow: React.FC<React.ComponentProps<typeof Row> & { dirs: (string | null)[] }> = ({ dirs, ...p }) => <Row {...p} n={useClipCount(dirs)} />;

// B-roll favorites' sub-folders, read from disk so the list mirrors the drive.
const Subfolders: React.FC<{ folder: string; dir: string | null }> = ({ folder, dir }) => {
  const { listing } = useListing(folder);
  const dirs = listing?.dir === folder ? listing.entries.filter((e) => e.type === "dir") : [];
  return (
    <>
      {dirs.map((d) => (
        <CountedRow key={d.path} dirs={[d.path]} label={d.name} indent on={!!dir && under(dir, d.path)} onClick={() => go(assetsUrl(d.path))} title={d.path} />
      ))}
    </>
  );
};

const AddFavorites: React.FC<{ onAdded: () => void }> = ({ onAdded }) => {
  const [path, setPath] = useState("");
  const add = async () => {
    const folders = (await fetch("/api/library").then((r) => r.json())).folders as string[];
    const res = await fetch("/api/library", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folders: [...folders, path.trim()] }) });
    if (!res.ok) return void toast.error(await res.text());
    setPath("");
    onAdded();
  };
  return (
    <form onSubmit={(e) => (e.preventDefault(), void add())} className="flex max-w-xl gap-2">
      <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="Paste the folder's path, e.g. /Volumes/Drive/B-roll favorites" className="le-input h-9 rounded-[10px] px-3 text-[13px]" spellCheck={false} />
      <button type="submit" disabled={!path.trim()} className="le-btn-primary h-9 shrink-0 rounded-[10px] px-3 text-[13px]">
        <FolderPlus className="size-3.5" /> Add folder
      </button>
    </form>
  );
};

const ShelfView: React.FC<{ shelf: Shelf; places: Places; reload: () => void }> = ({ shelf, places, reload }) => {
  const [folders, setFolders] = useState<{ folder: string; project: string }[] | null>(null);
  useEffect(() => void (shelf === "projects" && projectsApi.folders().then(setFolders).catch(() => setFolders([]))), [shelf]);
  if (shelf === "projects")
    return (
      <div>
        <Head h="Project folders" p="Each project's footage, where it is on disk. Opening one browses it." />
        {!folders ? <ListSkeleton /> : folders.length ? <div className="lb-folders">{folders.map((f) => <FolderCard key={f.folder} dir={f.folder} name={f.project} single cover={folders.length <= 24} />)}</div> : <EmptyState compact title="No projects yet" />}
      </div>
    );
  if (shelf === "broll")
    return (
      <div>
        <Head h="B-roll favorites" p={SHELVES[0].line} />
        {places.broll.length === 1 ? (
          <Browse key={places.broll[0]} dir={places.broll[0]} bare />
        ) : (
          <>
            {places.broll.length > 0 && <div className="lb-folders mb-6">{places.broll.map((f) => <FolderCard key={f} dir={f} />)}</div>}
            <AddFavorites onAdded={reload} />
          </>
        )}
      </div>
    );
  if (shelf === "drives")
    return (
      <div>
        <Head h="Drives and folders" p="Everything Connie may open, as it is on disk." />
        {places.drives.length ? <div className="lb-folders">{places.drives.map((p) => <FolderCard key={p.path} dir={p.path} name={p.name} icon={HardDrive} cover={false} meta={p.path} />)}</div> : <EmptyState compact title="No folders yet" text="Add one in Settings, under Folders." />}
      </div>
    );
  const s = SHELVES.find((x) => x.id === shelf)!;
  const dir = places[s.key] as string | null;
  const packed = places.packs.filter((p) => p.shelf === shelf);
  // Sounds has left the menu; it lists every sound in the packs with what the graphics step uses it for.
  const sounds = (shelf === "music" || shelf === "sfx") && (
    <button onClick={() => go("/?home=sounds")} className="mb-5 flex items-center gap-1 text-[13px] text-ink-2 hover:text-ink">
      Every sound in your packs, and what each is used for <ChevronRight className="size-3.5" />
    </button>
  );
  const fromPacks = packed.length > 0 && (
    <div className="mb-6">
      <div className="res-h" style={{ marginTop: 0 }}>From your packs</div>
      <div className="lb-folders">{packed.map((p) => <FolderCard key={p.dir} dir={p.dir} meta={p.pack} />)}</div>
    </div>
  );
  return (
    <div>
      <Head h={s.label} p={s.line} />
      {sounds}
      {fromPacks}
      {dir ? <Browse key={dir} dir={dir} bare /> : <EmptyState compact={!!fromPacks} title={`No ${s.label.toLowerCase()} folder yet`} text="Pick the folder in Settings, under Where things live. The Library shows it as it is on disk." action={{ label: "Open Settings", onClick: () => go("/?home=settings") }} />}
    </div>
  );
};

type Hit = { path: string; name: string; folder: string; desc?: string; quote?: string; at?: number; exists: boolean };

// Search over the whole Library: what's seen (clip descriptions, tags, names) and what's said (transcripts).
const Results: React.FC<{ q: string }> = ({ q }) => {
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    setHits(null);
    const ask = new AbortController();
    const t = setTimeout(() => void fetch(`/api/catalog/search?scope=all&q=${encodeURIComponent(q)}`, { signal: ask.signal }).then((r) => r.json()).then((j) => setHits(j.results.filter((h: Hit) => h.exists))).catch(() => {}), 250);
    return () => (clearTimeout(t), ask.abort());
  }, [q]);
  if (!hits) return <ListSkeleton />;
  if (!hits.length) return <div className="none">Nothing said or seen for “{q}”. <span className="text-ink-3">Every word has to match; clips without a description or transcript are found by their file and folder names.</span></div>;
  const said = hits.filter((h) => h.quote);
  const seen = hits.filter((h) => !h.quote);
  return (
    <div>
      {said.length > 0 && (
        <>
          <div className="res-h" style={{ marginTop: 0 }}>
            Said<span className="font-normal text-ink-3">{said.length} in transcripts</span>
          </div>
          <div className="said">
            {said.map((h) => (
              <div key={h.path + h.at} className="sr" onClick={() => setOpen(h.path)} title={h.path}>
                <span className="pic" style={{ backgroundImage: `url("${fileThumb(h.path, h.at ?? 1)}")` }} />
                <span>
                  <div className="q">“{h.quote}”</div>
                  <div className="srcl">{h.name}{h.at !== undefined ? ` · ${Math.floor(h.at / 60)}:${String(Math.floor(h.at % 60)).padStart(2, "0")}` : ""}</div>
                </span>
                <span />
              </div>
            ))}
          </div>
        </>
      )}
      {seen.length > 0 && (
        <>
          <div className="res-h" style={said.length ? undefined : { marginTop: 0 }}>
            Seen<span className="font-normal text-ink-3">{seen.length === 200 ? "first 200" : seen.length} in your folders</span>
          </div>
          <div className="lb-grid">
            {seen.map((h) => (
              <AssetCard key={h.path} path={h.path} name={h.name} at={h.at} meta={h.desc ?? h.folder} onOpen={() => setOpen(h.path)} />
            ))}
          </div>
        </>
      )}
      {open && <Lightbox file={open} onClose={() => setOpen(null)} />}
    </div>
  );
};

export const LibrarySection: React.FC<{ dir: string | null; shelf: string | null; selects: boolean }> = ({ dir, shelf, selects }) => {
  const { places, reload } = usePlaces();
  const [q, setQ] = useState("");
  const [projectCount, setProjectCount] = useState<number | null>(null);
  useEffect(() => void projectsApi.folders().then((f) => setProjectCount(f.length)).catch(() => {}), []);
  const asking = q.trim();
  // Which shelf a browsed folder belongs to, so the left list keeps its place.
  const owner: Shelf =
    (shelf as Shelf) ||
    (dir &&
      places &&
      (places.broll.some((f) => under(dir, f))
        ? "broll"
        : (SHELVES.find((s) => s.id !== "broll" && places[s.key] && under(dir, places[s.key] as string))?.id ?? places.packs.find((p) => under(dir, p.dir))?.shelf ?? "projects"))) ||
    "broll";
  return (
    <section className="proto w-full min-w-0 pb-10">
      <div className="page-head">
        <h1>Library</h1>
        <span className="sub">Your folders. Reusable assets on the left; each project's footage under Projects.</span>
      </div>
      <label className="bigsearch lb-q">
        <SearchIcon />
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setQ("")} placeholder="Search what's said or seen, like “coffee” or “running”" aria-label="Search the Library" autoFocus={new URLSearchParams(location.search).has("find")} autoComplete="off" spellCheck={false} />
      </label>
      <div className="lib">
        <nav className="tree" aria-label="Library">
          <h4>Reusable</h4>
          {SHELVES.map((s) => (
            <React.Fragment key={s.id}>
              <CountedRow dirs={s.id === "broll" ? (places?.broll ?? []) : [places?.[s.key] as string | null]} label={s.label} on={owner === s.id && (!dir || s.id !== "broll" || places?.broll.includes(dir) === true)} onClick={() => go(shelfUrl(s.id))} />
              {s.id === "broll" && places?.broll.map((f) => <Subfolders key={f} folder={f} dir={dir} />)}
            </React.Fragment>
          ))}
          <h4>Projects</h4>
          <Row label="Project folders" n={projectCount} on={owner === "projects"} onClick={() => go(shelfUrl("projects"))} />
          <Row label="Drives and folders" on={owner === "drives"} onClick={() => go(shelfUrl("drives"))} />
        </nav>
        <div className="min-w-0">{asking ? <Results q={asking} /> : !places ? <ListSkeleton /> : dir && selects ? <Selects dir={dir} /> : dir ? <Browse key={dir} dir={dir} /> : <ShelfView shelf={owner} places={places} reload={() => void reload()} />}</div>
      </div>
    </section>
  );
};
