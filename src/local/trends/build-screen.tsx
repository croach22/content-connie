// One trend build (?trend=<id>): the creator's original beside your version on one transport,
// notes pinned to a moment, the template's own controls, and every rendered version.
import { AlertTriangle, ArrowUpRight, Check, ChevronLeft, Clapperboard, Loader2, MessageSquarePlus, Pause, Pencil, Play, RefreshCw, X } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast, Toaster } from "sonner";
import { ActivityPill } from "../activity-pill";
import { Thumb } from "../thumb";
import { ago, mediaUrl, tc, thumbUrl, trendsApi, type Build, type Field, type Template } from "./api";

const FieldInput: React.FC<{ f: Field; value: string | number; onChange: (v: string | number) => void }> = ({ f, value, onChange }) =>
  f.type === "choice" ? (
    <div className="flex flex-wrap gap-1">
      {f.choices!.map((c) => (
        <button key={c} onClick={() => onChange(c)} aria-pressed={value === c} className={`le-chip ${value === c ? "border-app-accent bg-app-accent/10 text-ink" : ""}`}>
          {c}
        </button>
      ))}
    </div>
  ) : (
    <input
      type={f.type === "number" ? "number" : "text"}
      defaultValue={value}
      key={String(value)}
      min={f.min}
      max={f.max}
      step={f.step}
      maxLength={f.maxLength}
      onBlur={(e) => {
        const v = f.type === "number" ? Number(e.target.value) : e.target.value;
        if (v !== value) onChange(v);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className="le-input"
      spellCheck={false}
    />
  );

export const TrendBuild: React.FC<{ id: string }> = ({ id }) => {
  const [build, setBuild] = useState<Build | null>(null);
  const [template, setTemplate] = useState<Template | null>(null);
  const [vid, setVid] = useState<string | null>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [slow, setSlow] = useState(false);
  const [sound, setSound] = useState<"ours" | "ref">("ours");
  const [draft, setDraft] = useState<{ at: number; text: string } | null>(null);
  const [busy, setBusy] = useState<"render" | "timeline" | null>(null);
  const ours = useRef<HTMLVideoElement>(null);
  const ref = useRef<HTMLVideoElement>(null);

  const load = useCallback(async () => {
    const [b, o] = await Promise.all([trendsApi.build(id), trendsApi.overview()]);
    if (!b) return;
    setBuild(b);
    setTemplate(o.templates.find((x) => x.id === b.template) ?? null);
  }, [id]);
  useEffect(() => void load(), [load]);

  const rendering = build?.versions.some((v) => v.status === "rendering");
  useEffect(() => {
    if (!rendering) return;
    const timer = setInterval(() => void load(), 2000);
    return () => clearInterval(timer);
  }, [rendering, load]);

  const ready = build?.versions.filter((v) => v.status === "ready") ?? [];
  const current = build?.versions.find((v) => v.id === vid) ?? ready[ready.length - 1] ?? build?.versions[build.versions.length - 1] ?? null;
  const notes = build?.notes.filter((n) => n.versionId === current?.id).sort((a, b) => a.at - b.at) ?? [];
  const changed = build && current && (JSON.stringify(build.options) !== JSON.stringify(current.options) || JSON.stringify(build.media) !== JSON.stringify(current.media));

  const both = () => [ours.current, ref.current].filter(Boolean) as HTMLVideoElement[];
  const seek = (s: number) => both().forEach((v) => (v.currentTime = Math.max(0, Math.min(s, v.duration || s))));
  const toggle = () => {
    if (!ours.current) return;
    if (ours.current.paused) {
      if (ref.current) ref.current.currentTime = ours.current.currentTime;
      both().forEach((v) => void v.play().catch(() => {}));
    } else both().forEach((v) => v.pause());
  };
  useEffect(() => both().forEach((v) => (v.playbackRate = slow ? 0.25 : 1)), [slow, current?.id]);
  useEffect(() => {
    if (ours.current) ours.current.muted = sound !== "ours";
    if (ref.current) ref.current.muted = sound !== "ref";
  }, [sound, current?.id, template?.ref]);

  const startNote = () => {
    both().forEach((v) => v.pause());
    setDraft({ at: ours.current?.currentTime ?? 0, text: "" });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.code === "Space") (e.preventDefault(), toggle());
      if (e.key === "m" || e.key === "M") (e.preventDefault(), startNote());
      if (e.key === "ArrowLeft") seek((ours.current?.currentTime ?? 0) - 1 / 30);
      if (e.key === "ArrowRight") seek((ours.current?.currentTime ?? 0) + 1 / 30);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const act = async (kind: "render" | "timeline", fn: () => Promise<void>) => {
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const render = () =>
    act("render", async () => {
      const b = await trendsApi.render(id);
      setBuild(b);
      setVid(null);
    });
  const timeline = () =>
    act("timeline", async () => {
      const { path } = await trendsApi.timeline(id);
      location.href = `/?project=${encodeURIComponent(path)}`;
    });
  const saveNote = async () => {
    if (!draft?.text.trim() || !current) return;
    setBuild(await trendsApi.note(id, { versionId: current.id, at: draft.at, text: draft.text }));
    setDraft(null);
  };
  const addRef = async () => {
    const file = prompt(`Path to the original reel you saved for ${template!.name} (an .mp4 in one of your folders):`);
    if (!file) return;
    try {
      await trendsApi.setRef(template!.id, file.trim().replace(/^'|'$/g, ""));
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (!build || !template) return <div className="grid h-screen place-items-center bg-app-bg text-ink-3"><Loader2 className="size-5 animate-spin" /></div>;
  const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const go = (x: number) => seek(Math.max(0, Math.min(1, (x - r.left) / r.width)) * dur);
    go(e.clientX);
    const move = (ev: PointerEvent) => go(ev.clientX);
    const up = () => (window.removeEventListener("pointermove", move), window.removeEventListener("pointerup", up));
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div className="flex h-screen flex-col bg-app-bg text-[12px] text-ink">
      <header className="flex h-11 shrink-0 items-center gap-3 border-b border-app-hairline px-3">
        <a href="/?home=projects" className="le-btn-ghost h-7 px-2" title="Back to projects">
          <ChevronLeft className="size-4" />
          Projects
        </a>
        <Clapperboard className="size-4 text-app-accent" />
        <h1 className="truncate text-[13px] font-semibold text-ink">{build.name}</h1>
        <span className="shrink-0 text-ink-3">{template.name}</span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <ActivityPill />
          {template.editable && (
            <button onClick={() => void timeline()} disabled={busy !== null} className="le-btn" title="Open the cuts as a timeline you can drag, trim and re-order">
              {busy === "timeline" ? <Loader2 className="size-3.5 animate-spin" /> : <Pencil className="size-3.5 text-ink-2" />}
              Edit as timeline
            </button>
          )}
          <button onClick={() => void render()} disabled={busy !== null || rendering} className="le-btn-primary">
            {rendering ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {rendering ? "Rendering…" : changed ? "Render with changes" : "Render another"}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 grid-cols-2 gap-px bg-app-hairline">
            <figure className="relative flex min-h-0 flex-col bg-black">
              <figcaption className="absolute left-3 top-3 z-10 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-300">Original · {template.credit.handle}</figcaption>
              {template.ref ? (
                <video ref={ref} src={mediaUrl(template.ref)} playsInline preload="auto" className="min-h-0 w-full flex-1 object-contain" onClick={toggle} />
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
                  <p className="max-w-xs text-[12px] leading-5 text-ink-2">Add the original reel to compare it with yours frame by frame. It stays on this computer.</p>
                  <div className="flex gap-2">
                    <a href={template.credit.url} target="_blank" rel="noreferrer" className="le-btn">
                      Watch on Instagram
                      <ArrowUpRight className="size-3.5" />
                    </a>
                    <button onClick={() => void addRef()} className="le-btn">
                      Add the clip
                    </button>
                  </div>
                </div>
              )}
            </figure>
            <figure className="relative flex min-h-0 flex-col bg-black">
              <figcaption className="absolute left-3 top-3 z-10 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-300">Yours{current ? ` · ${current.id}` : ""}</figcaption>
              {current?.status === "ready" ? (
                <video
                  ref={ours}
                  key={current.file}
                  src={mediaUrl(current.file)}
                  playsInline
                  preload="auto"
                  className="min-h-0 w-full flex-1 object-contain"
                  onClick={toggle}
                  onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
                  onSeeked={(e) => setT(e.currentTarget.currentTime)}
                  onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                />
              ) : current?.status === "failed" ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center">
                  <AlertTriangle className="size-5 text-amber-600" />
                  <p className="text-[12px] text-ink-2">This render didn't finish.</p>
                  <p className="max-w-sm break-words font-mono text-[11px] text-ink-3">{current.error}</p>
                  <button onClick={() => void render()} className="le-btn mt-1">
                    Try again
                  </button>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 text-ink-2">
                  <Loader2 className="size-5 animate-spin" />
                  <p>Rendering {current?.id ?? "your first version"}…</p>
                  <p className="text-[11px] text-ink-3">It shows up here when it's done. You can leave this page.</p>
                </div>
              )}
            </figure>
          </div>

          <div className="shrink-0 border-t border-app-hairline bg-app-well px-4 pb-2 pt-3">
            <div className="relative h-5 cursor-pointer" onPointerDown={scrub} role="slider" aria-label="Time" aria-valuemin={0} aria-valuemax={dur} aria-valuenow={t}>
              <div className="absolute inset-x-0 top-2 h-1 rounded bg-black/10" />
              <div className="absolute left-0 top-2 h-1 rounded bg-white/70" style={{ width: `${dur ? (t / dur) * 100 : 0}%` }} />
              {notes.map((n) => (
                <span key={n.id} title={`${tc(n.at)} · ${n.text}`} className={`absolute top-1 size-3 -translate-x-1/2 rounded-full border-2 border-app-well ${n.resolved ? "bg-neutral-500" : "bg-amber-400"}`} style={{ left: `${dur ? (n.at / dur) * 100 : 0}%` }} />
              ))}
              <div className="absolute top-0.5 size-4 -translate-x-1/2 rounded-full border-2 border-white bg-app-well" style={{ left: `${dur ? (t / dur) * 100 : 0}%` }} />
            </div>
            <div className="mt-2 flex items-center gap-3">
              <button onClick={toggle} className="grid size-7 place-items-center rounded-full bg-white text-black" aria-label={playing ? "Pause" : "Play"}>
                {playing ? <Pause className="size-3.5" /> : <Play className="ml-0.5 size-3.5" />}
              </button>
              <span className="font-mono tabular-nums text-ink">{tc(t)}</span>
              <span className="font-mono tabular-nums text-ink-3">/ {tc(dur)}</span>
              <button onClick={() => setSlow((s) => !s)} aria-pressed={slow} className={`le-chip ${slow ? "border-app-accent text-ink" : ""}`} title="Play both at quarter speed to compare the motion">
                ¼ speed
              </button>
              {template.ref && (
                <button onClick={() => setSound((s) => (s === "ours" ? "ref" : "ours"))} className="le-chip" title="Which side you hear">
                  Sound: {sound === "ours" ? "yours" : "original"}
                </button>
              )}
              <span className="flex-1" />
              <span className="hidden text-[11px] text-ink-3 lg:inline">Space play · ← → one frame · M note</span>
              <button onClick={startNote} disabled={current?.status !== "ready"} className="le-btn">
                <MessageSquarePlus className="size-3.5 text-amber-600" />
                Note at {tc(t)}
              </button>
            </div>
          </div>

          <div className="flex shrink-0 gap-2 overflow-x-auto border-t border-app-hairline p-3">
            {build.versions.map((v) => (
              <button key={v.id} onClick={() => setVid(v.id)} aria-pressed={current?.id === v.id} className={`w-28 shrink-0 overflow-hidden rounded-app border text-left transition-colors ${current?.id === v.id ? "border-app-accent" : "border-app-hairline hover:border-app-hairline-strong"}`}>
                <div className="relative aspect-video bg-app-well">
                  {v.status === "ready" ? <Thumb src={thumbUrl(v.file, 1)} /> : <span className="absolute inset-0 grid place-items-center text-ink-3">{v.status === "rendering" ? <Loader2 className="size-4 animate-spin" /> : <AlertTriangle className="size-4 text-amber-600" />}</span>}
                </div>
                <div className="flex items-center justify-between px-1.5 py-1 text-[11px]">
                  <span className="font-medium text-ink">{v.id}</span>
                  <span className="text-ink-3">{ago(v.createdAt)}</span>
                </div>
              </button>
            ))}
          </div>
        </main>

        <aside className="flex w-80 shrink-0 flex-col border-l border-app-hairline">
          <div className="le-pane-header">Template controls</div>
          <div className="space-y-3 border-b border-app-hairline p-3">
            {template.fields.map((f) => (
              <div key={f.flag} className="space-y-1.5">
                <div className="le-label">{f.label}</div>
                <FieldInput f={f} value={build.options[f.flag] ?? f.default} onChange={(v) => void trendsApi.update(id, { options: { ...build.options, [f.flag]: v } }).then(setBuild)} />
              </div>
            ))}
            <p className="text-[11px] leading-4 text-ink-3">
              {changed ? "Changed since this version. Press Render with changes to see it." : `${build.media.length} files${build.song ? ", cut to your song" : ", silent"}.`}
            </p>
          </div>
          <div className="le-pane-header justify-between">
            <span>Notes{current ? ` on ${current.id}` : ""}</span>
            <span className="font-normal text-ink-3">{notes.filter((n) => !n.resolved).length} open</span>
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
            {draft && (
              <form
                className="space-y-2 rounded-app border border-amber-400/40 bg-amber-400/5 p-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveNote();
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="rounded bg-amber-400/15 px-1.5 py-px font-mono text-[11px] text-amber-600">{tc(draft.at)}</span>
                  <button type="button" onClick={() => setDraft(null)} className="text-ink-3 hover:text-ink" aria-label="Cancel note">
                    <X className="size-3.5" />
                  </button>
                </div>
                <textarea
                  autoFocus
                  value={draft.text}
                  onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) (e.preventDefault(), void saveNote());
                    if (e.key === "Escape") setDraft(null);
                  }}
                  placeholder="What should change here?"
                  rows={2}
                  className="le-input h-auto resize-none py-1.5"
                />
                <button type="submit" disabled={!draft.text.trim()} className="le-btn-primary w-full">
                  Save note
                </button>
              </form>
            )}
            {notes.length === 0 && !draft && <p className="px-1 py-6 text-center text-[12px] leading-5 text-ink-3">Pause on a moment and press M to pin a note. Claude reads these when it makes the next version.</p>}
            {notes.map((n) => (
              <div key={n.id} className={`group rounded-app border border-app-hairline p-2 ${n.resolved ? "opacity-50" : "bg-app-surface"}`}>
                <div className="flex items-center gap-2">
                  <button onClick={() => seek(n.at)} className="rounded bg-amber-400/15 px-1.5 py-px font-mono text-[11px] text-amber-600 hover:bg-amber-400/25">
                    {tc(n.at)}
                  </button>
                  <span className="text-[11px] text-ink-3">{ago(n.createdAt)}</span>
                  <button onClick={() => void trendsApi.resolve(id, n.id, !n.resolved).then(setBuild)} className="ml-auto inline-flex items-center gap-1 text-[11px] text-ink-3 hover:text-ink">
                    <Check className="size-3" />
                    {n.resolved ? "Reopen" : "Done"}
                  </button>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-[12px] leading-[18px] text-ink">{n.text}</p>
              </div>
            ))}
          </div>
        </aside>
      </div>
      <Toaster theme="dark" />
    </div>
  );
};
