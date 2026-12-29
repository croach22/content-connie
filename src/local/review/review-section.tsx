// A clipping episode opened from the home screen (?board=<episode>): its board of clips with status, versions and the approve gate.
// A card opens the clip screen (?review=<ep>&clip=<key>); nothing is shared until the editor approves it there or here.
import { Check, ChevronLeft, ExternalLink, Loader2, Plus } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { go } from "../projects/api";
import { ClipCard } from "../ui/clip-card";
import { reviewApi, STATUS, thumbUrl, type Clip, type Episode } from "./api";

export const openClip = (ep: string, clip: string, v?: string) =>
  (location.href = `/?review=${encodeURIComponent(ep)}&clip=${encodeURIComponent(clip)}${v ? `&v=${v}` : ""}`);
// The client's own page (client/), which sees only approved clips, captions and public notes.
export const openOutside = (episode: string) => window.open(`/client/#${encodeURIComponent(episode)}`, "_blank");

const publishPrompt = (e: Episode) =>
  `Publish the client review page for ${e.episode}: the page is client/ in the editor's folder and its data is \`npm run review -- bundle\` (approved clips, captions and public notes only; nothing about how clips are made). Update the claude.ai Artifact for it, don't change who it's shared with, tell me the link and stop.`;

export const ReviewSection: React.FC<{ board: string }> = ({ board }) => {
  const [episodes, setEpisodes] = useState<{ name: string; dir: string; registered: boolean }[]>([]);
  const [current, setCurrent] = useState<string | null>(board);
  const [episode, setEpisode] = useState<Episode | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void reviewApi.episodes().then((list) => {
      setEpisodes(list);
      setCurrent((c) => c ?? list.filter((e) => e.registered).at(-1)?.name ?? list.at(-1)?.name ?? null);
    });
  }, []);
  const dir = episodes.find((e) => e.name === current)?.dir;
  const registered = episodes.find((e) => e.name === current)?.registered;
  const reload = useCallback(() => {
    if (dir && registered) void reviewApi.episode(dir).then(setEpisode).catch((e) => toast.error(e.message));
    else setEpisode(null);
  }, [dir, registered]);
  useEffect(reload, [reload]);

  const pick = (name: string) => setCurrent(name);
  const add = async () => {
    if (!dir) return;
    setBusy("register");
    try {
      await reviewApi.register(dir);
      setEpisodes(await reviewApi.episodes());
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const approve = async (c: Clip) => {
    const v = c.versions.at(-1)!;
    setBusy(c.key);
    try {
      await reviewApi.approve(episode!.dir, c.key, v.id);
      toast.success(`${c.title.slice(0, 40)}… approved to share`);
      reload();
    } finally {
      setBusy(null);
    }
  };

  const shared = episode?.clips.filter((c) => c.sharedVersionId).length ?? 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-3 flex items-center gap-2">
        <button className="le-btn-ghost -ml-2 h-7 px-1.5 text-ink-2" onClick={() => go("/?home=projects")}>
          <ChevronLeft className="size-4" /> Projects
        </button>
        {episodes.map((e) => (
          <button key={e.name} onClick={() => pick(e.name)} className={`le-chip ${current === e.name ? "border-app-hairline-strong bg-app-raised text-ink" : ""}`}>
            {e.name.replace(/^ep0?/, "Ep ")}
            {!e.registered && <span className="ml-1 text-ink-3">·</span>}
          </button>
        ))}
      </div>

      {episodes.length === 0 && <div className="le-skeleton h-60 w-full" />}
      {episodes.length > 0 && current && !registered && (
        <div className="rounded-app-card border border-dashed border-app-hairline-strong px-4 py-10 text-center text-[12px] text-ink-2">
          {current} isn't in review yet.
          <div className="mt-3">
            <button className="le-btn-primary" onClick={() => void add()} disabled={busy === "register"}>
              {busy === "register" ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Add {current} to review
            </button>
          </div>
        </div>
      )}

      {episode && (
        <>
          <div className="mb-3 flex items-center gap-3 rounded-app-card border border-app-hairline bg-app-surface px-3 py-2 text-[12px]">
            <span className={`size-2 rounded-full ${shared ? "bg-emerald-400" : "bg-neutral-600"}`} />
            <span className="text-ink">
              Outside page: {shared} of {episode.clips.length} clips approved
            </span>
            <span className="text-ink-3">The client sees approved versions and public comments only</span>
            <span className="flex-1" />
            <button className="le-btn" onClick={() => openOutside(episode.episode)} title="What the client will see, served from this Mac">
              <ExternalLink className="size-3.5" /> Preview outside view
            </button>
            <button
              className="le-btn"
              disabled={!shared}
              onClick={() => void navigator.clipboard.writeText(publishPrompt(episode)).then(() => toast("Prompt copied. Paste it into a Claude session to publish."))}
            >
              Copy publish prompt
            </button>
          </div>
          <div className="grid min-h-0 grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3 overflow-y-auto pb-6">
            {episode.clips.map((c) => (
              <Card key={c.key} ep={episode} c={c} busy={busy === c.key} onApprove={() => void approve(c)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

const STAGE = { internal: "editing", approved: "in_review", changes_requested: "changes_requested", client_approved: "approved" } as const;

const Card: React.FC<{ ep: Episode; c: Clip; busy: boolean; onApprove: () => void }> = ({ ep, c, busy, onApprove }) => {
  const latest = c.versions.at(-1)!;
  const draft = latest.publicN == null;
  return (
    <ClipCard
      title={`${c.rank}. ${c.title}`}
      stage={STAGE[c.status]}
      statusLabel={STATUS[c.status].label}
      thumb={thumbUrl(latest.render, 4)}
      version={draft ? `${latest.id} draft` : `V${latest.publicN}`}
      draft={draft}
      versions={c.versions.length}
      duration={latest.duration}
      openNotes={c.comments.filter((x) => !x.resolved && !x.parentId && x.kind !== "approval").length}
      meta={`${latest.segments.length} segment${latest.segments.length > 1 ? "s" : ""} · ${c.versions.length} version${c.versions.length > 1 ? "s" : ""}`}
      onClick={() => openClip(ep.dir, c.key)}
      action={
        c.sharedVersionId !== latest.id ? (
          <button className="le-btn-primary" onClick={onApprove} disabled={busy}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />} Approve to share
          </button>
        ) : (
          <span className="text-[11px] text-ink-3">V{latest.publicN} is live</span>
        )
      }
    />
  );
};
