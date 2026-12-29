// The editor's clip screen (?review=<ep>&clip=<key>): watch the render, comment internal or public, approve to share,
// or open the version's timeline in the editor to change the cut. Timeline edits come back as a re-cut prompt;
// the HyperFrames render stays the deliverable.
import { Check, ChevronLeft, ChevronRight, Clapperboard, Columns2, Copy, Film, Loader2, Undo2 } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast, Toaster } from "sonner";
import { mediaPath, reviewApi, STATUS, type Episode, type Version } from "./api";
import { CommentThread, Composer, NoteFilter, noteCounts, type ComposerHandle, type NoteStatus } from "../ui/comment-thread";
import { CompareView } from "../ui/compare-view";
import { ReviewPlayer, type Marker, type PlayerHandle, type Span } from "../ui/review-player";
import { openClip } from "./review-section";

type Filter = "all" | "public" | "internal";

const recutPrompt = (e: Episode, key: string, v: Version, segs: [number, number][]) =>
  `Re-cut ${e.episode} clip ${v.internalName} (review: ${key} ${v.id}) to these source segments from my timeline edit: ${JSON.stringify(segs)}. ` +
  `Follow this show's clip revision round (edges, captions, QA), render the new version, then run \`npm run review -- register ${e.dir}\` in the editor's folder so it shows up as a draft. Don't upload or send anything.`;

export const ClipReview: React.FC<{ ep: string; clipKey: string; versionId: string | null }> = ({ ep, clipKey, versionId }) => {
  const [episode, setEpisode] = useState<Episode | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [at, setAt] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<NoteStatus>("all");
  const [mark, setMark] = useState<{ in: number | null; out: number | null }>({ in: null, out: null });
  const [loop, setLoop] = useState<Span | null>(null);
  const [compare, setCompare] = useState<string | null>(() => new URLSearchParams(location.search).get("compare"));
  const player = useRef<PlayerHandle>(null);
  const composer = useRef<ComposerHandle>(null);
  // I and O keep the range the right way round: a new in-point past the out-point drops the out, and the reverse.
  const markIn = useCallback((s: number) => setMark((m) => ({ in: s, out: m.out != null && m.out > s ? m.out : null })), []);
  const markOut = useCallback((s: number) => setMark((m) => ({ in: m.in != null && m.in < s ? m.in : null, out: s })), []);
  const clearRange = useCallback(() => (setMark({ in: null, out: null }), setLoop(null)), []);
  const focusNote = useCallback(() => composer.current?.focus(), []);
  const reload = useCallback(() => void reviewApi.episode(ep).then(setEpisode).catch((e) => toast.error(e.message)), [ep]);
  useEffect(reload, [reload]);
  useEffect(() => {
    const t = setInterval(reload, 5000); // outside comments and timeline notes land in files
    return () => clearInterval(t);
  }, [reload]);

  const idx = episode?.clips.findIndex((c) => c.key === clipKey) ?? -1;
  const clip = episode?.clips[idx];
  const v = clip ? (clip.versions.find((x) => x.id === versionId) ?? clip.versions.at(-1)!) : null;
  const comments = useMemo(
    () => (clip && v ? clip.comments.filter((c) => c.versionId === v.id && (filter === "all" || c.visibility === filter)) : []),
    [clip, v, filter],
  );
  const onTime = useCallback((s: number) => setAt(s), []);
  if (!episode || !clip || !v) return <div className="grid h-screen place-items-center bg-app-bg text-ink-3"><Loader2 className="size-5 animate-spin" /></div>;

  const all = clip.comments.filter((c) => c.versionId === v.id);
  const count = (f: Filter) => all.filter((c) => !c.parentId && (f === "all" || c.visibility === f)).length;
  const openOn = (vid: string) => noteCounts(clip.comments.filter((c) => c.versionId === vid)).open;
  const vName = (x: Version) => (x.publicN ? `V${x.publicN}` : `${x.id} draft`);
  const range: Span | null = mark.in != null && mark.out != null ? [mark.in, mark.out] : null;
  const other = compare ? clip.versions.find((x) => x.id === compare && x.id !== v.id) : undefined;
  const openVersion = (id: string, cmp = other?.id) => (location.href = `/?review=${encodeURIComponent(episode.dir)}&clip=${encodeURIComponent(clip.key)}&v=${id}${cmp && cmp !== id ? `&compare=${cmp}` : ""}`);
  const markers: Marker[] = all.filter((c) => !c.parentId).map((c) => ({ id: c.id, at: c.clipSeconds, end: c.endSeconds, label: c.author.name, tone: c.visibility === "internal" ? "internal" : c.author.role === "client" ? "client" : "editor" }));
  const onMarker = (m: Marker) => (setActive(m.id), setLoop(m.end != null ? [m.at, m.end] : null));
  const transport = { fps: episode.source.fps, mark, loop, onMarkIn: markIn, onMarkOut: markOut, onClear: clearRange, onFocusNote: focusNote, onTime };
  const footer = <span className="text-[11px] text-ink-3">Rendered MP4 · {v.internalName}</span>;
  const isShared = clip.sharedVersionId === v.id;
  const prevNotes = clip.versions.length > 1 ? clip.comments.filter((c) => c.versionId !== v.id && !c.parentId).length : 0;
  const diff = v.timelineDiff;
  const st = STATUS[clip.status];
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const openTimeline = () =>
    void run(async () => {
      const { path } = v.timeline ? { path: v.timeline } : await reviewApi.timeline(episode.dir, clip.key, v.id);
      location.href = `/?project=${encodeURIComponent(path)}`;
    });
  const go = (d: number) => {
    const next = episode.clips[(idx + d + episode.clips.length) % episode.clips.length];
    openClip(episode.dir, next.key);
  };

  return (
    <div className="flex h-screen flex-col bg-app-bg text-ink">
      <Toaster theme="dark" position="bottom-center" />
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-app-hairline px-3 text-[12.5px]">
        <button className="le-btn" onClick={() => (location.href = `/?board=${encodeURIComponent(episode.episode)}`)}>
          <ChevronLeft className="size-3.5" /> {episode.episode}
        </button>
        <span className="text-ink-3">{clip.rank}</span>
        <span className="max-w-[460px] truncate font-semibold text-ink">{clip.title}</span>
        <select
          className="h-7 rounded-app border border-app-hairline bg-app-surface px-2 text-[12px]"
          value={v.id}
          onChange={(e) => openVersion(e.target.value)}
          title="Versions, newest last, with open notes on each"
        >
          {clip.versions.map((x) => (
            <option key={x.id} value={x.id}>
              {vName(x)}
              {clip.sharedVersionId === x.id ? " · shared" : ""}
              {openOn(x.id) ? ` · ${openOn(x.id)} open` : ""}
            </option>
          ))}
        </select>
        {clip.versions.length > 1 && (
          <button
            className={`le-btn ${other ? "border-app-accent text-ink" : ""}`}
            aria-pressed={Boolean(other)}
            onClick={() => setCompare(other ? null : (clip.versions[clip.versions.indexOf(v) - 1] ?? clip.versions.find((x) => x.id !== v.id)!).id)}
            title="Play two versions side by side on one transport"
          >
            <Columns2 className="size-3.5" /> {other ? "Stop comparing" : "Compare versions"}
          </button>
        )}
        <span className={`rounded-full border px-2 py-px text-[11px] ${st.cls}`}>{st.label}</span>
        <span className="flex-1" />
        <div className="flex rounded-app border border-app-hairline p-0.5">
          <button className="inline-flex items-center gap-1 rounded bg-app-raised px-2 py-0.5 text-[12px] text-ink">
            <Film className="size-3.5" /> MP4
          </button>
          <button className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[12px] text-ink-2 hover:text-ink" onClick={openTimeline} disabled={busy}>
            <Clapperboard className="size-3.5" /> Timeline
          </button>
        </div>
        <button className="le-btn" onClick={() => go(-1)} aria-label="Previous clip">
          <ChevronLeft className="size-3.5" />
        </button>
        <span className="tabular-nums text-ink-3">
          {idx + 1} of {episode.clips.length}
        </span>
        <button className="le-btn" onClick={() => go(1)} aria-label="Next clip">
          <ChevronRight className="size-3.5" />
        </button>
        {isShared ? (
          <button className="le-btn" disabled={busy} onClick={() => void run(() => reviewApi.withdraw(episode.dir, clip.key))} title="Stop sharing this clip">
            <Undo2 className="size-3.5" /> Withdraw V{v.publicN}
          </button>
        ) : (
          <button className="le-btn-primary" disabled={busy} onClick={() => void run(() => reviewApi.approve(episode.dir, clip.key, v.id).then(() => toast.success("Approved to share")))}>
            <Check className="size-3.5" /> Approve to share{v.publicN ? ` (V${v.publicN})` : ""}
          </button>
        )}
      </header>
      <div className={`shrink-0 px-3 py-1.5 text-[11.5px] ${isShared ? "bg-sky-400/10 text-sky-600" : "bg-amber-400/10 text-amber-600"}`}>
        {isShared
          ? `The client can see this version as V${v.publicN}, with public comments only.`
          : clip.sharedVersionId
            ? `Only you can see this draft. The client still sees V${clip.versions.find((x) => x.id === clip.sharedVersionId)?.publicN} until you approve.`
            : "Only you can see this clip. Nothing is shared until you approve it."}
      </div>
      {diff?.changed && (
        <div className="flex shrink-0 items-center gap-3 border-b border-app-hairline bg-app-surface px-3 py-2 text-[12px]">
          <span className="text-ink">Your timeline differs from this render:</span>
          <span className="font-mono text-ink-2">
            {diff.segments.length} segment{diff.segments.length > 1 ? "s" : ""}, {diff.duration.toFixed(1)}s (render {v.duration.toFixed(1)}s)
          </span>
          <span className="flex-1" />
          <button
            className="le-btn"
            onClick={() => void navigator.clipboard.writeText(recutPrompt(episode, clip.key, v, diff.segments)).then(() => toast("Re-cut prompt copied. Paste it into a Claude session."))}
          >
            <Copy className="size-3.5" /> Copy re-cut prompt
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        {other ? (
          <CompareView
            ref={player}
            versions={clip.versions.map((x) => ({ id: x.id, label: `${vName(x)}${clip.sharedVersionId === x.id ? " · shared" : ""}`, src: mediaPath(x.render), duration: x.duration }))}
            left={other.id}
            right={v.id}
            onPick={(side, id) => (side === "left" ? setCompare(id === v.id ? null : id) : openVersion(id))}
            markers={markers}
            onMarker={onMarker}
            footer={footer}
            {...transport}
          />
        ) : (
          <ReviewPlayer ref={player} src={mediaPath(v.render)} duration={v.duration} markers={markers} onMarker={onMarker} footer={footer} {...transport} />
        )}
        <aside className="flex w-[380px] shrink-0 flex-col border-l border-app-hairline bg-app-bg">
          <div className="flex shrink-0 items-center gap-2 border-b border-app-hairline p-2 text-[12px]">
            <NoteFilter value={status} onChange={setStatus} counts={noteCounts(comments)} />
            <span className="flex-1" />
            <select className="h-7 rounded-app border border-app-hairline bg-app-surface px-1.5 text-[12px] capitalize" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Who can see the notes shown">
              {(["all", "public", "internal"] as const).map((f) => (
                <option key={f} value={f}>
                  {f === "all" ? "Public + internal" : f} ({count(f)})
                </option>
              ))}
            </select>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <CommentThread
              internal
              comments={comments}
              status={status}
              activeId={active}
              seek={(s) => (setLoop(null), player.current?.seek(s))}
              onLoop={(r) => (setLoop(r), player.current?.seek(r[0]), player.current?.play())}
              onReply={async (p, text) => void (await reviewApi.comment(episode.dir, { clip: clip.key, versionId: v.id, clipSeconds: p.clipSeconds, text, visibility: p.visibility ?? "internal", parentId: p.id }), reload())}
              onResolve={(c) => void reviewApi.resolve(episode.dir, c.id, !c.resolved).then(reload)}
            />
            {prevNotes > 0 && (
              <div className="px-4 pb-4 text-center text-[11px] text-ink-3">
                {prevNotes} notes on other versions ({noteCounts(clip.comments.filter((c) => c.versionId !== v.id)).open} open). Pick a version above to see them.
              </div>
            )}
          </div>
          <Composer
            ref={composer}
            internal
            at={at}
            range={range}
            onClearRange={clearRange}
            onDone={() => player.current?.focus()}
            onSend={async (text, visibility) => {
              player.current?.pause();
              await reviewApi.comment(episode.dir, { clip: clip.key, versionId: v.id, clipSeconds: range ? range[0] : (player.current?.time() ?? at), endSeconds: range?.[1], text, visibility });
              setMark({ in: null, out: null });
              reload();
            }}
            footer={!isShared ? <span className="text-[10.5px] text-ink-3">Public notes go out when you approve</span> : undefined}
          />
        </aside>
      </div>
    </div>
  );
};
