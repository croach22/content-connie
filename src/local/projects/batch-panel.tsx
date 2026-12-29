// A many-video project's batch stops, at the top of its page: what Connie proposes to cut (keep, drop, a note each,
// then approve the set or ask for another round). The pack's unit names them: moments, scripts or videos.
import { Check, Play, X } from "lucide-react";
import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Batch, BatchView, CutView, FinishVideo, Moment, Source } from "../../../server/batch";
import type { RunState } from "../../../server/connie-runs";
import { Thumb } from "../thumb";
import { clock, tc } from "../ui/format";
import { StatusLine } from "../ui/picture-card";
import { fileThumb, mediaUrl, plural, projectsApi, timelineUrl } from "./api";

const enc = encodeURIComponent;
// The server adds each card's length and first spoken line, keyed by the cut's file.
type Cards = { cards?: Record<string, { seconds: number; hook: string | null }>; run?: RunState };
export const batchApi = {
  get: (id: string): Promise<(BatchView & Cards) | null> => fetch(`/api/batch?id=${enc(id)}`).then((r) => r.json()),
  send: async (body: { id: string; keep?: number[]; notes?: { n: number; text: string }[]; text?: string; approveCut?: string; startStops?: boolean; retry?: number; retryRun?: boolean }): Promise<BatchView> => {
    const res = await fetch("/api/batch/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },
};

// The batch around an open cut, for the editor's stepper; null in a one-video project. Re-read when `tick` changes.
export const useBatchAround = (file: string | null, tick: unknown) => {
  const [found, setFound] = useState<{ id: string; view: BatchView } | null>(null);
  useEffect(() => {
    let live = true;
    if (file)
      void projectsApi
        .around(file)
        .then((a) => (a ? batchApi.get(a.project.id).then((v) => live && setFound(v ? { id: a.project.id, view: v } : null)) : live && setFound(null)))
        .catch(() => {});
    return () => void (live = false);
  }, [file, tick]);
  return found;
};
export const unitTitle = (v: BatchView) => unitOf(v).title;

const fileName = (f: string) => f.split("/").pop()!;
// What each unit is called, and what its sources are: a podcast's moment, a script's takes, a planned video's clips.
const UNITS = {
  moments: { one: "moment", title: "Moments", part: "part", empty: "Connie picks the moments to cut from this footage", read: (n: number) => `I read this as a podcast to clip: ${plural(n, "moment")}.` },
  scripts: { one: "script", title: "Scripts", part: "take", empty: "Connie matches each script to its takes in this footage", read: (n: number) => `I read this as a film day with ${plural(n, "script")}.` },
  videos: { one: "video", title: "Videos", part: "clip", empty: "Connie plans the videos to make from these selects", read: (n: number) => `I read these as selects for ${plural(n, "video")}.` },
} as const;
type UnitWords = (typeof UNITS)[keyof typeof UNITS];
const unitOf = (v: BatchView): UnitWords => UNITS[v.workflow.unit];
const length = (m: Moment) => m.sources.reduce((t, x) => t + x.to - x.from, 0);
const STATUS: Record<string, string> = { waiting: "Connie is listening", working: "Connie is working on it", offline: "Connie isn't connected right now. What you send is saved until Connie reconnects." };

// A card's options menu, given the file it shows; the project page owns what the menu does.
type MenuFor = (file: string | null) => React.ReactNode;
export const BatchPanel: React.FC<{ id: string; view: BatchView & Cards; onChange: (v: BatchView) => void; menuFor?: MenuFor }> = ({ id, view, onChange, menuFor }) => (
  <>
    {view.run?.error && !view.run.running && <RunStopped id={id} error={view.run.error} onChange={onChange} />}
    <Stage id={id} view={view} onChange={onChange} menuFor={menuFor} />
  </>
);
// True while the panel shows a card for each video of the batch, so the page lists only the videos it doesn't.
export const showsCards = (view: BatchView) => view.batch.here !== "moments" && (!!view.finishing || (!!view.batch.kept && view.workflow.batch.includes("cuts")));

// Why the last run on this project ended without an answer; Send notes again gives Connie the same notes. A card's
// Cut again is the other retry: it frees one video whose build stalled or failed.
const RunStopped: React.FC<{ id: string; error: string; onChange: (v: BatchView) => void }> = ({ id, error, onChange }) => {
  const { busy, act } = useAct(id, onChange);
  return (
    <div className="mb-4 flex items-center gap-3 rounded-[12px] border border-app-hairline bg-white px-4 py-3 text-[13px]" role="status">
      <span className="min-w-0 flex-1 break-words text-ink-2">{error}</span>
      <button type="button" className="le-btn h-8 shrink-0 px-3 text-[13px]" disabled={busy} onClick={() => void act(() => batchApi.send({ id, retryRun: true }).then(() => undefined))}>Send notes again</button>
    </div>
  );
};

const Stage: React.FC<{ id: string; view: BatchView; onChange: (v: BatchView) => void; menuFor?: MenuFor }> = ({ id, view, onChange, menuFor }) => {
  const { batch } = view;
  if (batch.here === "moments") return <MomentsReview id={id} view={view} onChange={onChange} />;
  if (view.finishing) return <FinishReview id={id} view={view} onChange={onChange} menuFor={menuFor} />;
  if (batch.kept && view.workflow.batch.includes("cuts")) return <CutsReview id={id} view={view} onChange={onChange} menuFor={menuFor} />;
  return null;
};

const Header: React.FC<{ title: string; sub: string; waiting: Batch["waiting"] }> = ({ title, sub, waiting }) => (
  <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
    <h2 className="text-[18px] font-semibold tracking-[-0.01em]">{title}</h2>
    <span className="text-[13px] text-ink-2">{sub}</span>
    {waiting && (
      <span className="ml-auto flex items-center gap-1.5 text-[12.5px] text-ink">
        <span className="size-1.5 rounded-full bg-app-accent" />
        Waiting on {waiting === "you" ? "you" : "Connie"}
      </span>
    )}
  </div>
);

const MomentsReview: React.FC<{ id: string; view: BatchView; onChange: (v: BatchView) => void }> = ({ id, view, onChange }) => {
  const { batch, messages, status } = view;
  const u = unitOf(view);
  const proposal = messages.findLast((m) => m.by === "claude" && m.moments);
  const [dropped, setDropped] = useState<number[]>([]);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [text, setText] = useState("");
  const [playing, setPlaying] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  // A new round starts every moment kept, with no notes.
  useEffect(() => (setDropped([]), setNotes({}), setText("")), [batch.round]);

  const kept = batch.moments.filter((m) => !dropped.includes(m.n));
  const noted = Object.entries(notes).filter(([, t]) => t.trim()).map(([n, t]) => ({ n: Number(n), text: t.trim() }));
  const send = async (body: { keep?: number[] }) => {
    setSending(true);
    try {
      onChange(await batchApi.send({ id, ...body, notes: noted, text }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  if (!proposal)
    return (
      <section className="mb-8 rounded-[14px] border border-app-hairline bg-white p-5">
        <Header title={u.title} sub={u.empty} waiting={batch.waiting} />
        <p className="text-[13px] text-ink-2">Nothing proposed yet. {STATUS[status]}</p>
      </section>
    );
  const asked = batch.waiting === "connie";
  const asks = asked ? messages.findLast((m) => m.by === "director") : undefined;
  return (
    <section className="mb-8 rounded-[14px] border border-app-hairline bg-white p-5">
      <Header title={u.title} sub={`Round ${batch.round} · ${plural(batch.moments.length, u.one)} proposed`} waiting={batch.waiting} />
      {/* What Connie decided the footage is, and why; the note box below is where to say she read it wrong. */}
      {proposal.kind && (
        <div className="mb-3 max-w-[70ch]">
          <p className="text-[14px] font-medium leading-[1.5] text-ink">{u.read(batch.moments.length)}</p>
          {proposal.why && <p className="mt-0.5 text-[13px] leading-[1.5] text-ink-2">{proposal.why}</p>}
        </div>
      )}
      {proposal.brief && (
        <p className="mb-3 flex max-w-[70ch] items-baseline gap-2 rounded-[10px] bg-app-well px-3 py-2 text-[13px]" title={proposal.brief.file}>
          <span className="shrink-0 font-medium text-ink">Using your brief</span>
          <span className="min-w-0 truncate text-ink-2">{proposal.brief.first}</span>
        </p>
      )}
      {proposal.text && <p className="mb-4 max-w-[70ch] text-[14px] leading-[1.55] text-ink">{proposal.text}</p>}
      {asked && (
        <div className="mb-4 rounded-[10px] bg-app-well px-3 py-2 text-[13px] text-ink-2">
          <p>You asked for another round. {STATUS[status]}</p>
          {asks?.text && <p className="mt-1 text-ink">“{asks.text}”</p>}
          {asks?.notes?.map((x) => (
            <p key={x.n} className="mt-1 text-ink">
              <span className="capitalize text-ink-3">{u.one} {x.n}:</span> {x.text}
            </p>
          ))}
        </div>
      )}
      <ol className="divide-y divide-app-hairline border-y border-app-hairline">
        {batch.moments.map((m) => (
          <MomentRow
            key={m.n}
            m={m}
            u={u}
            kept={!dropped.includes(m.n)}
            note={notes[m.n] ?? ""}
            locked={asked}
            playing={playing === m.n}
            onPlay={() => setPlaying(playing === m.n ? null : m.n)}
            onKeep={(k) => setDropped((d) => (k ? d.filter((x) => x !== m.n) : [...d, m.n]))}
            onNote={(t) => setNotes((n) => ({ ...n, [m.n]: t }))}
          />
        ))}
      </ol>
      {!asked && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            placeholder="Anything missing, or read it wrong (“it's a podcast”, “these are two scripts”)? Notes here ask Connie for another round"
            className="min-h-[44px] min-w-[280px] flex-1 resize-y rounded-[10px] border border-app-hairline px-3 py-2 text-[13.5px] outline-none focus:border-ink-3"
          />
          <button type="button" className="le-btn h-9 px-3 text-[13px]" disabled={sending || (!text.trim() && !noted.length)} onClick={() => void send({})}>
            Send notes for another round
          </button>
          <button type="button" className="le-btn-primary h-9 px-3.5 text-[13px]" disabled={sending || !kept.length} onClick={() => void send({ keep: kept.map((m) => m.n) })}>
            <Check className="size-4" /> Approve {plural(kept.length, u.one)}
          </button>
        </div>
      )}
    </section>
  );
};

// Plays a unit's sources one after another, each from its in to its out; nothing loads until it's opened.
const SourcePlayer: React.FC<{ sources: Source[]; part: string }> = ({ sources, part }) => {
  const [i, setI] = useState(0);
  const s = sources[i];
  const next = (t: number) => t >= s.to - 0.05 && i < sources.length - 1 && setI(i + 1);
  return (
    <>
      <video key={i} src={`${mediaUrl(s.file)}#t=${s.from},${s.to}`} autoPlay controls className="absolute inset-0 size-full bg-black object-contain" onTimeUpdate={(e) => next(e.currentTarget.currentTime)} onPause={(e) => next(e.currentTarget.currentTime)} onClick={(e) => e.stopPropagation()} />
      {sources.length > 1 && <span className="absolute left-1.5 top-1.5 rounded-[6px] bg-black/70 px-1.5 py-0.5 text-[11px] tabular-nums text-white">{part} {i + 1} of {sources.length}</span>}
    </>
  );
};

// One source: its file and in–out. Several: how many takes or clips, from how many files.
const sourceLine = (m: Moment, u: UnitWords) => {
  const files = [...new Set(m.sources.map((x) => x.file))];
  if (m.sources.length === 1) return `${fileName(files[0])} · ${tc(m.sources[0].from)}–${tc(m.sources[0].to)}`;
  return `${plural(m.sources.length, u.part)} · ${files.length === 1 ? fileName(files[0]) : `from ${plural(files.length, "file")}`}`;
};

const MomentRow: React.FC<{ m: Moment; u: UnitWords; kept: boolean; note: string; locked: boolean; playing: boolean; onPlay: () => void; onKeep: (k: boolean) => void; onNote: (t: string) => void }> = ({ m, u, kept, note, locked, playing, onPlay, onKeep, onNote }) => (
  <li className={`flex gap-4 py-3 ${kept ? "" : "opacity-50"}`}>
    <button type="button" onClick={onPlay} aria-label={playing ? `Stop ${m.title}` : `Play ${m.title}`} className="relative aspect-video w-[200px] shrink-0 overflow-hidden rounded-[10px] bg-app-well">
      {playing ? (
        <SourcePlayer sources={m.sources} part={u.part} />
      ) : (
        <>
          <Thumb src={fileThumb(m.sources[0].file, m.sources[0].from + 0.5)} fit="cover" />
          <span className="absolute inset-0 grid place-items-center">
            <span className="grid size-9 place-items-center rounded-full bg-black/55 text-white">
              <Play className="ml-0.5 size-4" />
            </span>
          </span>
          {m.sources.length > 1 && <span className="absolute bottom-1.5 left-1.5 rounded-[6px] bg-black/70 px-1.5 py-0.5 text-[11px] text-white">{plural(m.sources.length, u.part)}</span>}
          <span className="absolute bottom-1.5 right-1.5 rounded-[6px] bg-black/70 px-1.5 py-0.5 text-[11px] tabular-nums text-white">{tc(length(m))}</span>
        </>
      )}
    </button>
    <div className="min-w-0 flex-1">
      <div className="flex items-start gap-2">
        <span className="mt-[1px] text-[13px] tabular-nums text-ink-3">{m.n}</span>
        <div className="min-w-0 flex-1">
          <p className={`text-[14.5px] font-semibold leading-5 text-ink ${kept ? "" : "line-through decoration-ink-3"}`}>{m.title}</p>
          {m.why && <p className="mt-0.5 text-[13px] leading-5 text-ink-2">{m.why}</p>}
          {m.points && <p className="mt-1 text-[12.5px] leading-5 text-ink-2"><span className="text-ink-3">Talking points:</span> {m.points.join(" · ")}</p>}
          <p className="mt-1 truncate text-[12px] tabular-nums text-ink-3" title={m.sources.map((x) => `${x.file} ${tc(x.from)}–${tc(x.to)}`).join("\n")}>
            {sourceLine(m, u)}
          </p>
        </div>
        {!locked && (
          <div className="flex shrink-0 overflow-hidden rounded-[8px] border border-app-hairline text-[12.5px]" role="group" aria-label={`Keep or drop ${m.title}`}>
            <button type="button" aria-pressed={kept} onClick={() => onKeep(true)} className={`flex h-7 items-center gap-1 px-2.5 ${kept ? "bg-ink text-white" : "text-ink-2 hover:bg-black/[0.04]"}`}>
              <Check className="size-3.5" /> Keep
            </button>
            <button type="button" aria-pressed={!kept} onClick={() => onKeep(false)} className={`flex h-7 items-center gap-1 px-2.5 ${!kept ? "bg-ink text-white" : "text-ink-2 hover:bg-black/[0.04]"}`}>
              <X className="size-3.5" /> Drop
            </button>
          </div>
        )}
      </div>
      {!locked && (
        <input
          value={note}
          onChange={(e) => onNote(e.target.value)}
          placeholder={`Note on this ${u.one} (optional)`}
          className="mt-2 h-8 w-full max-w-[520px] rounded-[8px] border border-app-hairline px-2.5 text-[13px] outline-none focus:border-ink-3"
        />
      )}
    </div>
  </li>
);

// Each cut is an ordinary timeline with its own conversation: approving or asking for a redo here sends the same
// message the director view would, on that cut's file. A redo comes back as a new version and holds no other cut up.
const sendOn = async (file: string, body: { text?: string; approved?: boolean; polish?: boolean }) => {
  const res = await fetch(`/api/director/send?path=${enc(file)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(await res.text());
};
// Build agents cut the videos a few at a time, so a card says whether its video waits for one, has one, or failed.
const CUT_STATE: Record<CutView["state"], string> = { queued: "Queued", building: "Being cut", failed: "Failed", "to review": "To review", redo: "Redo asked", approved: "Approved" };
const pendingOf = (c: CutView) => (c.state === "failed" ? `Failed: ${c.reason}` : c.state === "queued" ? "Waiting for a free build slot" : c.state === "building" && c.project ? "Connie is cutting the next version" : "Connie is cutting this");
// Approving through the batch also starts the stops: one video's with it, or every video's with the last cut.
const approveCut = (id: string, file: string) => batchApi.send({ id, approveCut: file }).then(() => undefined);

// What a card says beyond its title: the plan's talking points (else the first sentence of its note), and the cut's
// length and first spoken line. Old batches without them show the title and state alone.
type Info = { summary?: string; hook?: string | null; seconds?: number };
const infoOf = (view: BatchView & Cards, n: number, file: string | null): Info => {
  const m = view.batch.moments.find((x) => x.n === n);
  const summary = m?.points?.length ? m.points.join(" · ") : m?.why?.split(/(?<=[.!?])\s/)[0];
  const card = file ? view.cards?.[file] : undefined;
  return { summary, hook: card?.hook, seconds: card?.seconds };
};

// Reloads the batch after an action, whether it worked or not.
const useAct = (id: string, onChange: (v: BatchView) => void) => {
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      const v = await batchApi.get(id).catch(() => null);
      if (v) onChange(v);
      setBusy(false);
    }
  };
  return { busy, act };
};

const CutsReview: React.FC<{ id: string; view: BatchView; onChange: (v: BatchView) => void; menuFor?: MenuFor }> = ({ id, view, onChange, menuFor }) => {
  const { batch } = view;
  const { busy, act } = useAct(id, onChange);
  const approve = (c: CutView) => approveCut(id, c.project!);
  const review = batch.cuts.filter((c) => c.state === "to review");
  const approved = batch.cuts.filter((c) => c.state === "approved").length;
  return (
    <section className="mb-8 rounded-[14px] border border-app-hairline bg-white p-5">
      <Header title="Cuts" sub={`${approved} of ${batch.cuts.length} approved`} waiting={batch.waiting} />
      <div className={GRID(view)}>
        {batch.cuts.map((c) => (
          <CutCard key={`${c.n}-${c.version}`} c={c} menu={menuFor?.(c.project)} info={infoOf(view, c.n, c.project)} frame={view.frame} state={c.state === "queued" || c.state === "building" || c.state === "failed" ? "pending" : c.state} label={CUT_STATE[c.state]} pending={pendingOf(c)} busy={busy} onApprove={() => void act(() => approve(c))} onRedo={(text) => void act(() => sendOn(c.project!, { text }))} onRetry={c.state === "building" || c.state === "failed" ? () => void act(() => batchApi.send({ id, retry: c.n }).then(() => undefined)) : undefined} />
        ))}
      </div>
      {review.length > 1 && (
        <div className="mt-5 flex items-center justify-end gap-3 border-t border-app-hairline pt-4">
          <span className="text-[13px] text-ink-2">{plural(review.length, "cut")} waiting on you</span>
          <button type="button" className="le-btn-primary h-9 px-3.5 text-[13px]" disabled={busy} onClick={() => void act(async () => { for (const c of review) await approve(c); })}>
            <Check className="size-4" /> Approve all {review.length}
          </button>
        </div>
      )}
    </section>
  );
};

// One video at the current batch stop: the stop's version, approved one by one or all together, or sent back.
const FINISH_STATE: Record<FinishVideo["state"], string> = { building: "Being built", "to review": "To review", redo: "Redo asked", approved: "Approved" };
const FinishReview: React.FC<{ id: string; view: BatchView; onChange: (v: BatchView) => void; menuFor?: MenuFor }> = ({ id, view, onChange, menuFor }) => {
  const f = view.finishing!;
  const u = unitOf(view);
  const { busy, act } = useAct(id, onChange);
  const review = f.videos.filter((v) => v.state === "to review");
  const approved = f.videos.filter((v) => v.state === "approved").length;
  return (
    <section className="mb-8 rounded-[14px] border border-app-hairline bg-white p-5">
      <Header title={f.done ? "Finished" : f.name} sub={f.done ? `${plural(f.videos.length, u.one)} approved through ${f.name}` : `Stop ${f.index + 1} of ${f.of} · ${approved} of ${plural(f.videos.length, u.one)} approved`} waiting={f.done ? null : !f.started || f.videos.some((v) => v.state === "to review") ? "you" : "connie"} />
      {!f.done && <p className="-mt-1 mb-4 text-[13px] text-ink-2">
        {f.next ? `Every ${u.one} goes through ${f.name} before any moves on to ${f.next}.` : `The last stop: every ${u.one} is finished once its ${f.name} is approved.`}
      </p>}
      {!f.started && (
        <div className="mb-4 flex items-center gap-3 rounded-[10px] bg-app-well px-3 py-2 text-[13px] text-ink-2">
          <span className="flex-1">Every cut is approved, but {f.name} hasn't been asked for yet.</span>
          <button type="button" className="le-btn-primary h-8 px-3 text-[13px]" disabled={busy} onClick={() => void act(() => batchApi.send({ id, startStops: true }).then(() => undefined))}>
            Start {f.name} for all {f.videos.length}
          </button>
        </div>
      )}
      <div className={GRID(view)}>
        {f.videos.map((v) => (
          <CutCard key={`${v.n}-${v.version}`} c={v} menu={menuFor?.(v.project)} info={infoOf(view, v.n, v.project)} frame={view.frame} state={!f.started ? "idle" : v.state === "building" ? "pending" : v.state} label={f.started ? FINISH_STATE[v.state] : "Not started"} pending={f.started ? `Connie is building ${f.name.toLowerCase()}` : "Not started"} busy={busy} onApprove={() => void act(() => sendOn(v.project!, { approved: true }))} onRedo={(text) => void act(() => sendOn(v.project!, { text }))} />
        ))}
      </div>
      {review.length > 1 && (
        <div className="mt-5 flex items-center justify-end gap-3 border-t border-app-hairline pt-4">
          <span className="text-[13px] text-ink-2">{plural(review.length, u.one)} waiting on you</span>
          <button type="button" className="le-btn-primary h-9 px-3.5 text-[13px]" disabled={busy} onClick={() => void act(async () => { for (const v of review) await sendOn(v.project!, { approved: true }); })}>
            <Check className="size-4" /> Approve all {review.length}
          </button>
        </div>
      )}
    </section>
  );
};

type CardState = "idle" | "pending" | "to review" | "redo" | "approved";
// Cards are a row each side by side: a small picture in the cut's own shape, the words beside it.
export const CARD_ROWS = "grid grid-cols-[repeat(auto-fill,minmax(400px,1fr))] gap-x-6 gap-y-5";
const GRID = (_v: BatchView) => CARD_ROWS;
const THUMB_H = 150;

// A batch video's card, in the cuts, at each stop and under Each video: the picture as it plays (graded, with what the
// stops added), title, summary, first spoken line, length and version, then the caller's status and actions.
export const CardFace: React.FC<{ n?: number; title: string; project: string | null; href?: string; at?: string | number; version?: number; info: Info; frame: BatchView["frame"]; pending: string; status: React.ReactNode; menu?: React.ReactNode; children?: React.ReactNode }> = ({ n, title, project, href, at, version, info, frame, pending, status, menu, children }) => {
  const width = Math.round((THUMB_H * (frame?.w ?? 4)) / (frame?.h ?? 5));
  const meta = [info.seconds ? clock(info.seconds) : null, `v${version ?? 1}`].filter(Boolean).join(" · ");
  return (
    <div className="flex min-w-0 gap-4">
      <div className="group relative shrink-0" style={{ width, height: THUMB_H }}>
        <a href={href} aria-label={href ? `Watch ${title}` : undefined} className={`relative block size-full overflow-hidden rounded-[10px] bg-app-well ${href ? "" : "pointer-events-none"}`}>
          {project ? (
            <>
              <Thumb src={`/api/timeline/thumb?path=${enc(project)}&at=${enc(String(at ?? version ?? 1))}&look=1`} fit="contain" />
              <span className="absolute inset-0 grid place-items-center opacity-0 transition-opacity group-hover:opacity-100">
                <span className="grid size-9 place-items-center rounded-full bg-black/55 text-white">
                  <Play className="ml-0.5 size-4" />
                </span>
              </span>
            </>
          ) : (
            <span className="absolute inset-0 grid place-items-center bg-[repeating-linear-gradient(135deg,transparent_0_10px,rgba(0,0,0,0.025)_10px_20px)] px-2 text-center text-[11.5px] leading-snug text-ink-3">{pending}</span>
          )}
        </a>
        {menu && <div className="absolute right-1.5 top-1.5">{menu}</div>}
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2 text-[15px] font-semibold leading-5 text-ink">
          {n !== undefined && <span className="text-[12.5px] font-normal tabular-nums text-ink-3">{n}</span>}
          <span className="min-w-0 truncate" title={title}>{title}</span>
        </p>
        {info.summary && <p className="mt-1 truncate text-[12.5px] leading-[1.45] text-ink-2" title={info.summary}>{info.summary}</p>}
        {info.hook && <p className="mt-1.5 line-clamp-2 text-[13px] leading-[1.45] text-ink" title={info.hook}>“{info.hook}”</p>}
        <div className="flex flex-wrap items-center gap-x-2.5">
          {project && <span className="mt-1.5 text-[12px] tabular-nums text-ink-3">{meta}</span>}
          {status}
        </div>
        {children}
      </div>
    </div>
  );
};

// The moment a video filed from this batch came from, found by its cut among the video's versions; null for a video
// filed by hand. Its card reads that moment's words and the cut's length and first line.
export const cutInfo = (view: BatchView & Cards, files: string[]) => {
  const cut = view.batch.cuts.find((c) => c.project && files.includes(c.project));
  return cut ? { n: cut.n, info: infoOf(view, cut.n, cut.project) } : null;
};

const CutCard: React.FC<{ c: { n: number; title: string; project: string | null; version?: number; note?: string }; info: Info; frame: BatchView["frame"]; state: CardState; label: string; pending: string; busy: boolean; menu?: React.ReactNode; onApprove: () => void; onRedo: (text: string) => void; onRetry?: () => void }> = ({ c, info, frame, state, label, pending, busy, menu, onApprove, onRedo, onRetry }) => {
  const [redo, setRedo] = useState(false);
  const [note, setNote] = useState("");
  return (
    <CardFace n={c.n} title={c.title} project={c.project} href={c.project ? `${timelineUrl(c.project)}&view=director` : undefined} version={c.version} info={info} frame={frame} pending={pending} menu={menu}
      status={<StatusLine step={state === "to review" ? undefined : label} approved={state === "approved"} waiting={state === "to review" ? "you" : state === "approved" || state === "idle" ? null : "Connie"} />}>
      {state === "pending" && c.project && <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-[1.45] text-ink-2">{pending}</p>}
      {state === "redo" && c.note && <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-[1.45] text-ink-2">“{c.note}”</p>}
      {onRetry && (
        <div className="mt-2 flex">
          <button type="button" className="le-btn h-8 px-3 text-[13px]" disabled={busy} onClick={onRetry} title="Ask Connie to cut this video again">Cut again</button>
        </div>
      )}
      {state === "to review" &&
        (redo ? (
          <div className="mt-2 space-y-2">
            <textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What should change? To point at a moment, open the cut and comment there." className="w-full resize-y rounded-[8px] border border-app-hairline px-2.5 py-1.5 text-[13px] outline-none focus:border-ink-3" />
            <div className="flex justify-end gap-2">
              <button type="button" className="le-btn-ghost h-8 px-2 text-[13px]" onClick={() => setRedo(false)}>Cancel</button>
              <button type="button" className="le-btn-primary h-8 px-3 text-[13px]" disabled={busy || !note.trim()} onClick={() => onRedo(note.trim())}>Send for a redo</button>
            </div>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="le-btn h-8 flex-1 whitespace-nowrap px-2.5 text-[13px]" disabled={busy} onClick={() => setRedo(true)}>Redo with a note</button>
            <button type="button" className="le-btn-primary h-8 flex-1 whitespace-nowrap px-2.5 text-[13px]" disabled={busy} onClick={onApprove}>
              <Check className="size-3.5" /> Approve
            </button>
          </div>
        ))}
    </CardFace>
  );
};
