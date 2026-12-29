// Inspiration's templates. A card opens a viewer: the creator's reel (muted until asked), About, then Make
// from your B-roll favorites or a folder, then Done; the build screen takes it from there. The video itself
// shows up under Projects.
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Folder, FolderOpen, Loader2, Music, Pause, Play, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FolderPicker } from "../folder-picker";
import { plural, projectsApi } from "../projects/api";
import { mediaUrl, openTrend, tc, thumbUrl, trendsApi, type Overview, type Scan, type Template } from "./api";

const RATIO: Record<string, string> = { "9:16": "9/16", "16:9": "16/9", "4:3": "4/3", "1:1": "1/1" };

// The design prototype's card (proto.css): the reel's poster, a hover scrub through eight of its frames, the
// shape tag and a Play pill; a click opens the viewer. Without a reference reel it shows the shape alone.
const FRAMES = 8;
const TemplateCard: React.FC<{ t: Template; onOpen: () => void }> = ({ t, onOpen }) => {
  const [times, setTimes] = useState<number[] | null>(null);
  const [at, setAt] = useState(0);
  const warm = () => {
    if (!t.ref || times) return;
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => {
      const ts = Array.from({ length: FRAMES }, (_, i) => ((i + 0.5) / FRAMES) * v.duration);
      ts.forEach((x) => (new Image().src = thumbUrl(t.ref!, x)));
      setTimes(ts);
      v.removeAttribute("src");
    };
    v.src = mediaUrl(t.ref);
  };
  const move = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(FRAMES - 1, Math.floor(((e.clientX - r.left) / r.width) * FRAMES))));
  };
  return (
    <button className="tcard" onClick={onOpen} onMouseEnter={warm} aria-label={`Open ${t.name}`}>
      <div className="pic" onMouseMove={move} style={t.ref ? { backgroundImage: `url("${thumbUrl(t.ref, 1)}")` } : undefined}>
        {!t.ref && (
          <span className="absolute inset-0 grid place-items-center">
            <span className="rounded-[3px] border border-current text-ink-3" style={{ aspectRatio: RATIO[t.aspect] ?? "9/16", height: 56 }} />
          </span>
        )}
        <div className={`scrub ${times ? "ready" : ""}`} style={times ? { backgroundImage: `url("${thumbUrl(t.ref!, times[at])}")`, backgroundSize: "cover", backgroundPosition: "center" } : undefined} />
        <span className="tag">{t.aspect}</span>
        <span className="tplay">
          <svg viewBox="0 0 24 24">
            <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
          </svg>
          Play
        </span>
      </div>
      <div className="nm">{t.name}</div>
      <div className="meta">{t.best}</div>
    </button>
  );
};

// The creator's reel, muted on every open: sound plays only after a click on Sound.
const Stage: React.FC<{ t: Template }> = ({ t }) => {
  const v = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [time, setTime] = useState({ at: 0, of: 0 });
  const toggle = () => v.current && (v.current.paused ? void v.current.play().catch(() => {}) : v.current.pause());
  if (!t.ref)
    return (
      <div className="flex flex-col items-center gap-3 text-center text-white/70">
        <span className="rounded-[4px] border border-white/40" style={{ aspectRatio: RATIO[t.aspect] ?? "9/16", height: 120 }} />
        <p className="max-w-[260px] text-[13px]">The original isn't on this Mac yet. Add it from the build screen to compare frame by frame.</p>
        <a href={t.credit.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-[10px] bg-white px-3 py-1.5 text-[13px] font-medium text-ink">
          Watch on Instagram <ArrowUpRight className="size-3.5" />
        </a>
      </div>
    );
  return (
    <div className="relative size-full">
      <video
        ref={v}
        src={mediaUrl(t.ref)}
        poster={thumbUrl(t.ref, 1)}
        muted={muted}
        autoPlay
        loop
        playsInline
        onClick={toggle}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onTimeUpdate={(e) => setTime({ at: e.currentTarget.currentTime, of: e.currentTarget.duration || 0 })}
        className="absolute inset-0 size-full cursor-pointer object-contain pb-11"
      />
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 rounded-[10px] bg-white/10 px-2 py-1.5 text-white">
        <button onClick={toggle} aria-label={paused ? "Play" : "Pause"} className="grid size-6 place-items-center">
          {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
        </button>
        <div
          className="h-1 flex-1 cursor-pointer rounded-full bg-white/25"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            if (v.current) v.current.currentTime = ((e.clientX - r.left) / r.width) * (v.current.duration || 0);
          }}
        >
          <i className="block h-full rounded-full bg-white" style={{ width: `${(100 * time.at) / (time.of || 1)}%` }} />
        </div>
        <span className="text-[11px] tabular-nums">{tc(time.at).slice(0, -2)}</span>
        <button onClick={() => setMuted((m) => !m)} className="flex items-center gap-1 rounded-[7px] px-1.5 py-0.5 text-[11.5px] hover:bg-white/15">
          {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
          {muted ? "Sound off" : "Sound on"}
        </button>
      </div>
    </div>
  );
};

const Row: React.FC<{ k: string; children: React.ReactNode }> = ({ k, children }) => (
  <div className="flex gap-3 border-t border-app-hairline py-2.5 text-[13px]">
    <span className="w-24 shrink-0 text-ink-3">{k}</span>
    <span className="min-w-0 flex-1 text-ink">{children}</span>
  </div>
);

const kindsOf = (t: Template) => (t.accepts.length === 2 ? "photos or clips" : t.accepts[0] === "photo" ? "photos" : "video clips");
const counts = (s: Scan) => `${plural(s.videos, "clip")} · ${plural(s.photos, "photo")}`;
type Source = { kind: "favorites" } | { kind: "folder"; dir: string; name: string };

// Make: B-roll favorites by default; "Use a specific folder instead" lists project folders with their counts,
// or any folder on this Mac through the picker.
const Make: React.FC<{ t: Template; onBack: () => void; onMade: (id: string, name: string) => void }> = ({ t, onBack, onMade }) => {
  const [fav, setFav] = useState<Scan | null>(null);
  const [src, setSrc] = useState<Source | null>(null);
  const [showFolders, setShowFolders] = useState(false);
  const [picking, setPicking] = useState(false);
  const [folders, setFolders] = useState<{ folder: string; project: string; client: string | null }[] | null>(null);
  const [scans, setScans] = useState<Record<string, Scan | "error">>({});
  const [name, setName] = useState(t.name);
  const [autoName, setAutoName] = useState(true);
  const [song, setSong] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void trendsApi
      .scanFavorites(t.id)
      .then((s) => {
        setFav(s);
        if (s.folders?.length) setSrc({ kind: "favorites" });
        else setShowFolders(true);
      })
      .catch(() => (setFav(null), setShowFolders(true)));
  }, [t.id]);
  const scanDir = (dir: string) => !scans[dir] && void trendsApi.scan(dir, t.id).then((s) => setScans((m) => ({ ...m, [dir]: s }))).catch(() => setScans((m) => ({ ...m, [dir]: "error" })));
  useEffect(() => {
    if (!showFolders || folders) return;
    void projectsApi.folders().then((list) => {
      const seen = new Set<string>();
      const uniq = list.filter((f) => !seen.has(f.folder) && seen.add(f.folder));
      setFolders(uniq);
      uniq.forEach((f) => scanDir(f.folder));
    });
  }, [showFolders]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (s: Source) => {
    setSrc(s);
    setSong(null);
    if (s.kind === "folder") scanDir(s.dir);
    if (autoName) setName(s.kind === "folder" ? `${t.name} · ${s.name}` : t.name);
  };

  const scan = !src ? null : src.kind === "favorites" ? fav : scans[src.dir] === "error" ? null : (scans[src.dir] as Scan | undefined) ?? null;
  const ok = !!scan && scan.usable.length >= t.min;
  const fit = !src || !scan ? null : !ok ? `${src.kind === "favorites" ? "Your favorites have" : `${src.name} has`} ${counts(scan)}. ${t.name} needs at least ${t.min} ${kindsOf(t)}.` : src.kind === "favorites" ? (scan.uses < scan.usable.length ? `Uses ${scan.uses} of the ${scan.usable.length} ${kindsOf(t)} in your favorites, spread across them` : `Uses all ${scan.usable.length} ${kindsOf(t)} in your favorites`) : `${scan.usable.length} file${scan.usable.length === 1 ? "" : "s"} this template can use${scan.max && scan.usable.length > scan.max ? ` (the first ${scan.max} are used)` : ""}`;

  const create = async () => {
    if (!src) return;
    setBusy(true);
    try {
      const b = await trendsApi.create({ template: t.id, name, song, ...(src.kind === "favorites" ? { favorites: true } : { folder: src.dir }) });
      await trendsApi.render(b.id);
      onMade(b.id, b.name);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };

  const FolderRow: React.FC<{ dir: string; label: string; sub?: string | null }> = ({ dir, label, sub }) => {
    const s = scans[dir];
    const on = src?.kind === "folder" && src.dir === dir;
    return (
      <button onClick={() => choose({ kind: "folder", dir, name: label })} aria-pressed={on} className={`flex w-full items-center gap-2 rounded-[10px] border px-3 py-2 text-left ${on ? "border-ink bg-app-canvas" : "border-app-hairline hover:border-app-hairline-strong"}`} title={dir}>
        <Folder className="size-3.5 shrink-0 text-ink-3" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{label}</span>
          {sub && <span className="block truncate text-[11.5px] text-ink-3">{sub}</span>}
        </span>
        <span className="shrink-0 text-[11.5px] tabular-nums text-ink-3">{s === "error" ? "Can't open" : s ? counts(s) : "…"}</span>
      </button>
    );
  };

  return (
    <>
      <button onClick={onBack} className="-ml-1 mb-3 flex items-center gap-0.5 text-[13px] text-ink-2 hover:text-ink">
        <ChevronLeft className="size-4" /> {t.name}
      </button>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
        <label className="block space-y-1.5">
          <span className="le-label">Name</span>
          <input value={name} onChange={(e) => (setName(e.target.value), setAutoName(false))} className="le-input" spellCheck={false} />
        </label>
        <div className="space-y-1.5">
          <div className="le-label">Footage</div>
          {fav?.folders?.length ? (
            <button onClick={() => choose({ kind: "favorites" })} aria-pressed={src?.kind === "favorites"} className={`flex w-full items-center gap-3 rounded-[12px] border p-2 text-left ${src?.kind === "favorites" ? "border-ink bg-app-canvas" : "border-app-hairline hover:border-app-hairline-strong"}`}>
              <span className="grid w-[92px] shrink-0 grid-cols-2 gap-0.5 overflow-hidden rounded-[8px]">
                {[0, 1, 2, 3].map((i) => {
                  const f = fav.usable[Math.floor((i * fav.usable.length) / 4)];
                  return <span key={i} className="relative block aspect-square bg-app-well">{f && <img src={thumbUrl(f, 1)} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />}</span>;
                })}
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-medium">B-roll favorites</span>
                <span className="block text-[12px] text-ink-3">{counts(fav)} · Library › B-roll favorites</span>
              </span>
            </button>
          ) : fav ? (
            <p className="text-[12.5px] text-ink-2">You have no B-roll favorites yet. Pick a folder of your selects below, or add favorites in the Library.</p>
          ) : (
            <div className="le-skeleton h-[72px]" />
          )}
          {fav?.folders?.length && !showFolders ? (
            <button onClick={() => setShowFolders(true)} className="text-[12.5px] font-medium text-app-accent hover:underline">
              Use a specific folder instead
            </button>
          ) : null}
          {showFolders && (
            <div className="space-y-1.5 pt-1">
              {!folders && <div className="le-skeleton h-24" />}
              {folders?.map((f) => <FolderRow key={f.folder} dir={f.folder} label={f.project} sub={[f.client, f.folder.split("/").pop()].filter(Boolean).join(" · ")} />)}
              {src?.kind === "folder" && !folders?.some((f) => f.folder === src.dir) && <FolderRow dir={src.dir} label={src.name} sub={src.dir} />}
              {picking ? (
                <FolderPicker start={null} onFolder={(dir) => choose({ kind: "folder", dir, name: dir.split("/").pop() || dir })} />
              ) : (
                <button onClick={() => setPicking(true)} className="flex w-full items-center gap-2 rounded-[10px] border border-dashed border-app-hairline-strong px-3 py-2 text-left text-[13px] text-ink-2 hover:text-ink">
                  <FolderOpen className="size-3.5" /> Choose a folder on this Mac…
                </button>
              )}
            </div>
          )}
          {fit && (
            <div className={`flex items-start gap-1.5 text-[12.5px] ${ok ? "text-emerald-700" : "text-amber-700"}`} aria-live="polite">
              {ok && <Check className="mt-0.5 size-3.5 shrink-0" />}
              {fit}
            </div>
          )}
        </div>
        <div className="space-y-1.5">
          <div className="le-label">Song</div>
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => setSong(null)} aria-pressed={!song} className={`le-chip ${!song ? "border-app-accent text-ink" : ""}`}>
              Silent, add it in Instagram
            </button>
            {scan?.audio.map((a) => (
              <button key={a} onClick={() => setSong(a)} aria-pressed={song === a} className={`le-chip ${song === a ? "border-app-accent text-ink" : ""}`} title={a}>
                <Music className="mr-1 size-3" />
                {a.split("/").pop()}
              </button>
            ))}
          </div>
          <p className="text-[11.5px] text-ink-3">To cut on a song's beat, put the audio file in the footage folder and it shows up here.</p>
        </div>
      </div>
      <button disabled={!ok || busy || !name.trim()} onClick={() => void create()} className="le-btn-primary mt-4 h-10 w-full rounded-[12px] text-[14px]">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        Create
      </button>
    </>
  );
};

// Expanded view: the creator's reel on the left, About → Make → Done on the right. Arrows and ←/→ move
// between templates; Esc closes.
const Viewer: React.FC<{ list: Template[]; at: number; make: boolean; onMove: (i: number) => void; onClose: () => void }> = ({ list, at, make, onMove, onClose }) => {
  const t = list[at];
  const [step, setStep] = useState<{ s: "about" | "make" } | { s: "done"; id: string; name: string }>({ s: make ? "make" : "about" });
  useEffect(() => setStep({ s: make ? "make" : "about" }), [t.id, make]);
  const move = (d: number) => onMove((at + d + list.length) % list.length);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches("input, textarea")) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") move(-1);
      else if (e.key === "ArrowRight") move(1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const nav = "absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25";
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 px-16 py-8" onClick={onClose} role="dialog" aria-label={t.name}>
      <button onClick={(e) => (e.stopPropagation(), move(-1))} className={`${nav} left-4`} aria-label="Previous template">
        <ChevronLeft className="size-5" />
      </button>
      <div className="flex h-[min(86vh,720px)] w-full max-w-[1040px] overflow-hidden rounded-[18px] bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="grid min-w-0 flex-1 place-items-center overflow-hidden bg-[#16171a] p-4">
          <Stage key={t.id} t={t} />
        </div>
        <div className="flex w-[380px] shrink-0 flex-col p-5">
          {step.s === "about" && (
            <>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="text-[20px] font-semibold tracking-[-0.01em]">{t.name}</h2>
                <span className="rounded-[6px] bg-app-canvas px-1.5 py-0.5 text-[11.5px] text-ink-2">{t.aspect}</span>
              </div>
              <p className="mb-4 text-[13.5px] leading-[1.5] text-ink-2">{t.blurb}</p>
              <Row k="You'll need">{t.best}</Row>
              <Row k="Song">{t.song}</Row>
              <Row k="Made by">
                {t.credit.handle} ·{" "}
                <a href={t.credit.url} target="_blank" rel="noreferrer" className="text-app-accent hover:underline">
                  Original
                </a>
              </Row>
              <span className="flex-1" />
              <button onClick={() => setStep({ s: "make" })} className="le-btn-primary h-10 w-full rounded-[12px] text-[14px]">
                Create with my footage
              </button>
              <p className="mt-2.5 text-[12px] leading-[1.5] text-ink-3">It cuts your shots to the beat of this format, from your B-roll favorites or a folder you point it to. Credit the creator when you post.</p>
            </>
          )}
          {step.s === "make" && <Make key={t.id} t={t} onBack={() => setStep({ s: "about" })} onMade={(id, name) => setStep({ s: "done", id, name })} />}
          {step.s === "done" && (
            <>
              <h2 className="mb-2 text-[20px] font-semibold tracking-[-0.01em]">Rendering now</h2>
              <p className="text-[13.5px] leading-[1.5] text-ink-2">
                <b className="text-ink">{step.name}</b> is being cut to the beat on this Mac. It shows up in Projects, and its build screen is where you watch it, leave notes and render another.
              </p>
              <span className="flex-1" />
              <button onClick={() => openTrend(step.id)} className="le-btn-primary h-10 w-full rounded-[12px] text-[14px]">
                Open it
              </button>
              <button onClick={() => setStep({ s: "about" })} className="le-btn mt-2 h-10 w-full rounded-[12px] text-[14px]">
                Make another
              </button>
            </>
          )}
        </div>
      </div>
      <button onClick={(e) => (e.stopPropagation(), move(1))} className={`${nav} right-4`} aria-label="Next template">
        <ChevronRight className="size-5" />
      </button>
      <button onClick={onClose} className="absolute right-4 top-4 grid size-9 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25" aria-label="Close">
        <X className="size-4" />
      </button>
    </div>
  );
};

export const TrendTemplates: React.FC = () => {
  const [data, setData] = useState<Overview | null>(null);
  const [open, setOpen] = useState<{ at: number; make: boolean } | null>(null);
  useEffect(() => void trendsApi.overview().then(setData).catch((e) => toast.error((e as Error).message)), []);

  return (
    <div>
      {!data && <div className="le-skeleton h-64 w-full" />}
      <div className="tgrid">
        {data?.templates.map((t, i) => <TemplateCard key={t.id} t={t} onOpen={() => setOpen({ at: i, make: false })} />)}
      </div>
      {open && data && <Viewer list={data.templates} at={open.at} make={open.make} onMove={(at) => setOpen({ at, make: false })} onClose={() => setOpen(null)} />}
    </div>
  );
};
