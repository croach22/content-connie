// A shoot's selects, opened from its folder in Assets: the moments in a footage folder's Connie/selects.json (server/selects.ts), as a
// poster grid. Opening one loops just its in/out off the drive; approve, deny and nudge save at once.
// Model steps (tagging, applying selects) are "Copy prompt" buttons for Claude, not buttons here.
import { Check, ChevronLeft, ChevronRight, ClipboardCopy, Loader2, ScanLine, Scissors, X } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Thumb } from "./thumb";

type Status = "candidate" | "approved" | "denied";
type Select = {
  id: string; source: string; in: number; out: number; peak: number; status: Status; by: "claude" | "editor";
  shot: string; themes: string[]; desc: string; notes: string; rating: string; fits43: boolean; altOf: string | null; host_in_shot: string;
};
type Source = { dur: number; res: string; captureFps?: number; sheets: string[] };
type View = {
  root: string; sources: Record<string, Source>; selects: Select[]; abs: Record<string, string>; unscanned: string[];
  scanning: { done: number; total: number; current: string } | null;
};

const mediaUrl = (p: string) => `/media${p.split("/").map(encodeURIComponent).join("/")}`;
const f1 = (n: number) => n.toFixed(1);
const post = async (url: string, body: unknown) => {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
};
const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast.success("Prompt copied", { description: "Paste it into Claude." }));

const STATUS_TABS: { id: Status | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "candidate", label: "To review" },
  { id: "approved", label: "Approved" },
  { id: "denied", label: "Denied" },
];

export const SelectsSection: React.FC<{ folder: string }> = ({ folder }) => {
  const [view, setView] = useState<View | null>(null);
  const [status, setStatus] = useState<Status | "all">("all");
  const [shot, setShot] = useState("");
  const [rating, setRating] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  // The order fixed when the reviewer opens, so approving under "To review" doesn't skip a card.
  const [queue, setQueue] = useState<string[]>([]);

  const load = useCallback(() => {
    if (!folder) return;
    void fetch(`/api/selects?path=${encodeURIComponent(folder)}`).then((r) => (r.ok ? r.json() : null)).then(setView);
  }, [folder]);
  useEffect(() => {
    setView(null);
    load();
    // Claude writes selects.json from the command line; pick its changes up without a reload.
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [folder, load]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (view?.selects ?? []).filter((s) => {
      if (status !== "all" && s.status !== status) return false;
      if (shot && s.shot !== shot) return false;
      if (rating && !rating.includes(s.rating)) return false;
      const hay = [s.desc, s.notes, s.source, s.shot, ...s.themes].join(" ").toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [view, status, shot, rating, q]);

  const update = async (id: string, patch: Partial<Select>) => {
    setView((v) => v && { ...v, selects: v.selects.map((s) => (s.id === id ? { ...s, ...patch, by: "editor" } : s)) });
    try {
      const saved = await post("/api/selects/update", { folder, id, patch });
      setView((v) => v && { ...v, selects: v.selects.map((s) => (s.id === id ? saved : s)) });
    } catch (e) {
      toast.error((e as Error).message);
      load();
    }
  };

  const counts = useMemo(() => {
    const c = { candidate: 0, approved: 0, denied: 0 };
    view?.selects.forEach((s) => c[s.status]++);
    return c;
  }, [view]);
  const scanned = view ? Object.keys(view.sources).length : 0;
  const name = folder.split("/").pop() ?? folder;
  const tagPrompt = `Tag the scanned clips in "${folder}" into selects: read the contact sheets in its selects/sheets folder and propose moments with the editor's \`npm run selects -- propose\`.`;
  const openIdx = open ? queue.indexOf(open) : -1;
  const current = open ? view?.selects.find((s) => s.id === open) : undefined;

  return (
    <section className="w-full min-w-0">
      <p className="mb-4 text-[11px] text-ink-3">
        Moments in this shoot's footage, kept as in/out points in <code className="text-ink-2">Connie/selects.json</code>. Nothing is copied or cut.
      </p>

      {!view && <div className="le-skeleton h-60 w-full" />}
      {view && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="flex rounded-app border border-app-hairline p-0.5">
              {STATUS_TABS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setStatus(t.id)}
                  className={`h-6 rounded-app px-2 text-[11px] ${status === t.id ? "bg-app-raised text-ink" : "text-ink-2 hover:text-ink"}`}
                >
                  {t.label}
                  <span className="ml-1 tabular-nums text-ink-3">{t.id === "all" ? view.selects.length : counts[t.id]}</span>
                </button>
              ))}
            </div>
            <select value={shot} onChange={(e) => setShot(e.target.value)} className="le-input h-7 w-auto text-[11px]">
              <option value="">All shots</option>
              <option value="environment">Environment</option>
              <option value="people">People</option>
              <option value="detail">Detail</option>
            </select>
            <select value={rating} onChange={(e) => setRating(e.target.value)} className="le-input h-7 w-auto text-[11px]">
              <option value="">All ratings</option>
              <option value="A">A only</option>
              <option value="AB">A and B</option>
            </select>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search description, theme, clip…" className="le-input h-7 w-64 text-[11px]" />
            <span className="ml-auto text-[11px] tabular-nums text-ink-3">
              {scanned} clip{scanned === 1 ? "" : "s"} scanned
            </span>
          </div>

          {view.scanning && (
            <div className="mb-3 flex items-center gap-2 rounded-app-card border border-app-hairline bg-app-surface px-3 py-2 text-[11px] text-ink-2">
              <Loader2 className="size-3.5 animate-spin" />
              Scanning {view.scanning.current} ({view.scanning.done}/{view.scanning.total})
            </div>
          )}
          {view.unscanned.length > 0 && !view.scanning && (
            <div className="mb-3 flex items-center gap-2 rounded-app-card border border-app-hairline bg-app-surface px-3 py-2 text-[11px] text-ink-2">
              <ScanLine className="size-3.5" />
              <span>
                {view.unscanned.length} video{view.unscanned.length === 1 ? "" : "s"} in {name} not scanned
              </span>
              <button
                className="le-btn-ghost ml-auto h-6 px-2 text-[11px]"
                title={view.unscanned.join(", ")}
                onClick={() =>
                  void post("/api/selects/scan", { folder, only: view.unscanned.join(",") }).then((j) => {
                    toast(`Scanning ${j.queued} clips`, { description: "Contact sheets, one frame at a time." });
                    setTimeout(load, 1000);
                  })
                }
              >
                Scan
              </button>
              <button className="le-btn-ghost h-6 px-2 text-[11px]" onClick={() => copy(`Scrub the B-roll in "${folder}" into selects.`)}>
                <ClipboardCopy className="mr-1 size-3" />
                Copy prompt
              </button>
            </div>
          )}

          {view.selects.length === 0 ? (
            <Empty
              text={scanned ? `${scanned} clips have contact sheets. Ask Claude to tag them into selects.` : "No selects for this shoot yet."}
              prompt={scanned ? tagPrompt : `Scrub the B-roll in "${folder}" into selects.`}
            />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
              {shown.map((s) => (
                <Card key={s.id} s={s} abs={view.abs[s.source]} src={view.sources[s.source]} onOpen={() => (setQueue(shown.map((x) => x.id)), setOpen(s.id))} />
              ))}
            </div>
          )}
        </>
      )}

      {current && openIdx >= 0 && view && (
        <Reviewer
          s={current}
          abs={view.abs[current.source]}
          src={view.sources[current.source]}
          pos={`${openIdx + 1} / ${queue.length}`}
          onUpdate={(patch) => update(current.id, patch)}
          onPrev={openIdx > 0 ? () => setOpen(queue[openIdx - 1]) : undefined}
          onNext={openIdx < queue.length - 1 ? () => setOpen(queue[openIdx + 1]) : undefined}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
};

const Empty: React.FC<{ text: string; prompt: string | null }> = ({ text, prompt }) => (
  <div className="flex w-full flex-col items-center gap-3 rounded-app-card border border-dashed border-app-hairline-strong px-6 py-12 text-center">
    <Scissors className="size-5 text-ink-3" />
    <div className="max-w-md text-[12px] text-ink-2">{text}</div>
    {prompt && (
      <button className="le-btn h-7 px-3 text-[11px]" onClick={() => copy(prompt)}>
        <ClipboardCopy className="mr-1.5 size-3" />
        Copy prompt for Claude
      </button>
    )}
  </div>
);

const STATUS_STYLE: Record<Status, string> = {
  candidate: "border-dashed border-app-hairline-strong",
  approved: "border-emerald-500/60",
  denied: "border-app-hairline opacity-45",
};

const Card: React.FC<{ s: Select; abs: string; src?: Source; onOpen: () => void }> = ({ s, abs, src, onOpen }) => (
  <button
    onClick={onOpen}
    title={s.notes || s.desc}
    className={`group overflow-hidden rounded-app-card border bg-app-surface text-left transition-colors hover:bg-app-raised ${STATUS_STYLE[s.status]}`}
  >
    <div className="relative aspect-video bg-app-well">
      <Thumb src={`/api/thumb?path=${encodeURIComponent(abs)}&t=${s.peak.toFixed(2)}`} />
      <span className="absolute left-1.5 top-1.5 rounded-app bg-black/70 px-1 text-[10px] font-semibold text-white">{s.rating}</span>
      {s.status === "approved" && (
        <span className="absolute right-1.5 top-1.5 grid size-4 place-items-center rounded-full bg-emerald-500">
          <Check className="size-3 text-black" />
        </span>
      )}
      {s.status === "denied" && (
        <span className="absolute right-1.5 top-1.5 grid size-4 place-items-center rounded-full bg-neutral-700">
          <X className="size-3 text-ink" />
        </span>
      )}
      <span className="absolute bottom-1.5 right-1.5 rounded-app bg-black/70 px-1 text-[10px] tabular-nums text-neutral-200">{f1(s.out - s.in)} s</span>
    </div>
    <div className="space-y-1 p-2">
      <div className="line-clamp-2 text-[12px] leading-snug text-ink">{s.desc || "No description"}</div>
      <div className="truncate text-[11px] tabular-nums text-ink-3">
        {s.source.replace(/\.[^.]+$/, "")} · {f1(s.in)}–{f1(s.out)} s · {s.shot}
        {src?.captureFps ? " · slow-mo" : ""}
        {!s.fits43 ? " · tight at 4:3" : ""}
      </div>
      {s.themes.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {s.themes.slice(0, 4).map((t) => (
            <span key={t} className="rounded-app bg-black/[0.06] px-1.5 text-[10px] text-ink-2">
              {t}
            </span>
          ))}
        </div>
      )}
    </div>
  </button>
);

// Loops [in, out) of the source in a plain <video>, streamed by range from the drive.
const Reviewer: React.FC<{
  s: Select; abs: string; src?: Source; pos: string;
  onUpdate: (p: Partial<Select>) => void; onPrev?: () => void; onNext?: () => void; onClose: () => void;
}> = ({ s, abs, src, pos, onUpdate, onPrev, onNext, onClose }) => {
  const video = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(s.in);
  const dur = src?.dur ?? s.out;
  // Show a little context around the select on the bar.
  const lo = Math.max(0, s.in - 3);
  const hi = Math.min(dur, s.out + 3);
  const pct = (x: number) => `${((x - lo) / (hi - lo)) * 100}%`;

  useEffect(() => {
    const v = video.current;
    if (v && (v.currentTime < s.in || v.currentTime >= s.out)) v.currentTime = s.in;
  }, [s.id, s.in, s.out]);

  const nudge = (k: "in" | "out", d: number) => onUpdate({ [k]: Math.round((s[k] + d) * 100) / 100 } as Partial<Select>);
  const at = (k: "in" | "out" | "peak") => onUpdate({ [k]: Math.round((video.current?.currentTime ?? t) * 100) / 100 } as Partial<Select>);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") onNext?.();
      else if (e.key === "ArrowLeft") onPrev?.();
      else if (e.key === "a") onUpdate({ status: "approved" }), onNext?.();
      else if (e.key === "d") onUpdate({ status: "denied" }), onNext?.();
      else if (e.key === "i") at("in");
      else if (e.key === "o") at("out");
      else if (e.key === "p") at("peak");
      else if (e.key === " ") {
        e.preventDefault();
        const v = video.current;
        if (v) v.paused ? void v.play() : v.pause();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-8" onClick={onClose}>
      <div className="flex w-full max-w-5xl flex-col gap-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 text-[11px] text-ink-2">
          <span className="tabular-nums">{pos}</span>
          <span className="truncate" title={abs}>
            {s.source} · {f1(s.in)}–{f1(s.out)} s · {s.id}
            {s.by !== "claude" ? " · edited by you" : ""}
          </span>
          <div className="ml-auto flex gap-1">
            <button className="le-btn-ghost h-7 w-7 p-0" disabled={!onPrev} onClick={onPrev} title="Previous (←)">
              <ChevronLeft className="size-4" />
            </button>
            <button className="le-btn-ghost h-7 w-7 p-0" disabled={!onNext} onClick={onNext} title="Next (→)">
              <ChevronRight className="size-4" />
            </button>
            <button className="le-btn-ghost h-7 w-7 p-0" onClick={onClose} title="Close (Esc)">
              <X className="size-4" />
            </button>
          </div>
        </div>
        <video
          key={abs}
          ref={video}
          src={mediaUrl(abs)}
          autoPlay
          muted
          playsInline
          className="max-h-[62vh] w-full rounded-app-card bg-black object-contain"
          onLoadedMetadata={(e) => (e.currentTarget.currentTime = s.in)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            setT(v.currentTime);
            if (v.currentTime >= s.out || v.currentTime < s.in - 0.5) v.currentTime = s.in;
          }}
        />
        <div
          className="relative h-6 cursor-pointer rounded-app bg-app-well"
          title="Click to jump"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const x = lo + ((e.clientX - r.left) / r.width) * (hi - lo);
            if (video.current) video.current.currentTime = Math.min(s.out - 0.05, Math.max(s.in, x));
          }}
        >
          <div className="absolute inset-y-0 rounded-app bg-app-accent/25" style={{ left: pct(s.in), width: `calc(${pct(s.out)} - ${pct(s.in)})` }} />
          <div className="absolute inset-y-0 w-px bg-amber-400" style={{ left: pct(s.peak) }} title={`Peak ${f1(s.peak)} s`} />
          <div className="absolute inset-y-0 w-0.5 bg-white" style={{ left: pct(Math.min(hi, Math.max(lo, t))) }} />
          <span className="absolute left-1 top-1 text-[10px] tabular-nums text-ink-3">{f1(lo)}</span>
          <span className="absolute right-1 top-1 text-[10px] tabular-nums text-ink-3">{f1(hi)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <button
            className={`le-btn h-8 px-3 ${s.status === "approved" ? "!bg-emerald-500 !text-black" : ""}`}
            onClick={() => (onUpdate({ status: "approved" }), onNext?.())}
            title="Approve and go to the next (A)"
          >
            <Check className="mr-1 size-3.5" />
            Approve
          </button>
          <button
            className={`le-btn h-8 px-3 ${s.status === "denied" ? "!bg-neutral-600" : ""}`}
            onClick={() => (onUpdate({ status: "denied" }), onNext?.())}
            title="Deny and go to the next (D)"
          >
            <X className="mr-1 size-3.5" />
            Deny
          </button>
          <span className="mx-2 h-5 w-px bg-app-hairline" />
          <Nudge label="In" value={s.in} onMinus={() => nudge("in", -0.25)} onPlus={() => nudge("in", 0.25)} onHere={() => at("in")} hotkey="I" />
          <Nudge label="Out" value={s.out} onMinus={() => nudge("out", -0.25)} onPlus={() => nudge("out", 0.25)} onHere={() => at("out")} hotkey="O" />
          <button className="le-btn-ghost h-7 px-2" onClick={() => at("peak")} title="Set the peak frame at the playhead (P)">
            Peak here
          </button>
          <span className="ml-auto text-ink-3">
            {s.shot} · {s.rating}
            {src?.captureFps ? " · slow-mo" : ""}
            {!s.fits43 ? " · tight at 4:3" : ""}
          </span>
        </div>
        <div className="rounded-app-card border border-app-hairline bg-app-surface px-3 py-2">
          <div className="text-[12px] text-ink">{s.desc}</div>
          {s.notes && <div className="mt-0.5 text-[11px] text-amber-600/80">{s.notes}</div>}
          {s.themes.length > 0 && <div className="mt-1 text-[11px] text-ink-3">{s.themes.join(" · ")}</div>}
        </div>
        <div className="text-[10px] text-ink-3">A approve · D deny · ← → move · I / O set in / out · P peak · Space play/pause</div>
      </div>
    </div>
  );
};

const Nudge: React.FC<{ label: string; value: number; onMinus: () => void; onPlus: () => void; onHere: () => void; hotkey: string }> = ({
  label, value, onMinus, onPlus, onHere, hotkey,
}) => (
  <div className="flex items-center gap-0.5 rounded-app border border-app-hairline px-1">
    <span className="px-1 text-ink-3">{label}</span>
    <button className="le-btn-ghost h-6 w-6 p-0" onClick={onMinus} title={`${label} −0.25 s`}>
      −
    </button>
    <span className="w-10 text-center tabular-nums text-ink">{f1(value)}</span>
    <button className="le-btn-ghost h-6 w-6 p-0" onClick={onPlus} title={`${label} +0.25 s`}>
      +
    </button>
    <button className="le-btn-ghost h-6 px-1.5" onClick={onHere} title={`Set ${label.toLowerCase()} at the playhead (${hotkey})`}>
      here
    </button>
  </div>
);
