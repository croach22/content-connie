// One project: its videos as posters, and the tools to correct how timelines were filed. An empty project
// shows the message that hands its footage to Connie.
// Everything here edits the project's record; no timeline or footage file is moved, renamed or deleted.
import { Check, ChevronLeft, Copy, Play, Plus } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Dialog, Menu } from "../ui/dialog";
import { EmptyState } from "../ui/empty-state";
import { ago } from "../ui/format";
import { CARD_GRID, PictureCard, StatusLine } from "../ui/picture-card";
import { go, mediaUrl, plural, projectsApi, timelineUrl, type Card, type ClipView, type EditOp, type ProjectView } from "./api";
import { BatchPanel, CARD_ROWS, CardFace, batchApi, cutInfo, showsCards } from "./batch-panel";
import { NewClip } from "./new-project";

type Asking = { kind: "project" } | { kind: "remove" } | { kind: "clip-new" } | { kind: "hidden" } | { kind: "rename" | "move" | "merge" | "versions"; clip: string };
const fileName = (f: string) => f.split("/").pop()!.replace(/\.editor\.json$/, "");

export const ProjectPage: React.FC<{ id: string }> = ({ id }) => {
  const [project, setProject] = useState<ProjectView | null | undefined>();
  const [others, setOthers] = useState<Card[]>([]);
  const [asking, setAsking] = useState<Asking | null>(null);
  // A many-video project's moments and cuts; null for one video per project.
  const [batch, setBatch] = useState<Awaited<ReturnType<typeof batchApi.get>>>(null);
  const load = useCallback(() => Promise.all([projectsApi.one(id).then(setProject), batchApi.get(id).then(setBatch)]).catch((e) => toast.error((e as Error).message)), [id]);
  useEffect(() => {
    void load();
    const t = setInterval(() => !document.hidden && void load(), 10000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => void projectsApi.cards().then((c) => setOthers(c.filter((x) => x.kind === "project" && x.id !== id))).catch(() => {}), [id]);

  const inspiration = project?.inspiration;
  const [based, setBased] = useState<string | null>(null);
  useEffect(() => {
    if (inspiration) void projectsApi.reels().then((r) => setBased(r.find((x) => x.id === inspiration)?.title ?? null)).catch(() => {});
  }, [inspiration]);

  const close = useCallback(() => setAsking(null), []);
  const edit = async (e: EditOp, done?: string) => {
    try {
      await projectsApi.edit(e);
      if (done) toast.success(done, { duration: 1800 });
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  if (project === undefined) return <div className="le-skeleton h-60 w-full" />;
  if (project === null) return <EmptyState title="This project isn't here any more" action={{ label: "All projects", onClick: () => go("/?home=projects") }} />;
  const clip = asking && "clip" in asking ? project.clips.find((c) => c.id === asking.clip) : undefined;

  const menuOf = (c: (typeof project.clips)[number]) => (
    <Menu
      label={`Options for ${c.name}`}
      align={batch ? "start" : "end"}
      items={[
        { label: "Versions and exports", onClick: () => setAsking({ kind: "versions", clip: c.id }) },
        { label: "Rename", onClick: () => setAsking({ kind: "rename", clip: c.id }) },
        ...(others.length ? [{ label: "Move to another project", onClick: () => setAsking({ kind: "move", clip: c.id }) }] : []),
        ...(project.clips.length > 1 ? [{ label: "Combine with another clip", onClick: () => setAsking({ kind: "merge", clip: c.id }) }] : []),
        { label: "Hide from this project", onClick: () => void edit({ op: "clip-hide", id, clip: c.id }, "Hidden. The file is untouched") },
      ]}
    />
  );
  // A video with a card in the batch panel above isn't listed a second time.
  const carded = !!batch && showsCards(batch);
  const listed = carded ? project.clips.filter((c) => !cutInfo(batch!, c.versions.map((v) => v.file))) : project.clips;

  return (
    <section className="w-full min-w-0 pb-10">
      <button onClick={() => go("/?home=projects")} className="le-btn-ghost -ml-2 mb-3 h-7 px-1.5 text-[13px] text-ink-2">
        <ChevronLeft className="size-4" />
        Projects
      </button>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="mr-auto min-w-0">
          <h1 className="truncate text-[26px] font-semibold tracking-[-0.02em]">{project.name}</h1>
          <p className="mt-0.5 text-[14px] text-ink-2">{[project.client, project.clips.length ? plural(project.clips.length, "video") : "No videos yet", based && `based on “${based}”`].filter(Boolean).join(" · ")}</p>
          {project.problem && <p className="mt-1 text-[12.5px] text-amber-700">{project.problem}</p>}
          {project.folders[0] && <p className="mt-1 truncate text-[12px] text-ink-3" title={project.folders.join("\n")}>{[project.folders[0].split("/").filter(Boolean).pop(), project.folders.length > 1 && `+${project.folders.length - 1} more`].filter(Boolean).join(" ")}</p>}
        </div>
        {project.hidden.length > 0 && (
          <button className="le-btn-ghost h-8 text-ink-2" onClick={() => setAsking({ kind: "hidden" })}>
            {project.hidden.length} hidden
          </button>
        )}
        <button className="le-btn h-8 rounded-[10px] px-3 text-[13px]" onClick={() => setAsking({ kind: "project" })}>Edit project</button>
        {project.folders.length > 0 && project.clips.length > 0 && (
          <button className="le-btn h-8 rounded-[10px] px-3 text-[13px]" onClick={() => setAsking({ kind: "clip-new" })}>
            <Plus className="size-3.5" /> Blank video
          </button>
        )}
      </div>

      {batch && <BatchPanel id={id} view={batch} onChange={(v) => (setBatch(v), void load())} menuFor={(file) => { const c = file && project.clips.find((x) => x.versions.some((v) => v.file === file)); return c ? menuOf(c) : null; }} />}
      {batch && listed.length > 0 && <h2 className="mb-3 text-[15px] font-semibold">{carded ? "Other videos" : "Each video"}</h2>}
      {project.clips.length === 0 && !batch?.batch.round && <HandToConnie project={project} onBlank={() => setAsking({ kind: "clip-new" })} />}
      <div className={batch ? CARD_ROWS : CARD_GRID}>
        {listed.map((c) => {
          const latest = c.versions[0];
          const status = latest.progress ? <StatusLine step={latest.progress.step} waiting={latest.progress.waiting === "you" ? "you" : latest.progress.waiting === "connie" ? "Connie" : null} approved={latest.progress.approved} /> : undefined;
          const menu = menuOf(c);
          // A many-video project shows each video as its batch cards do; a one-video project keeps the picture grid.
          if (batch) {
            const from = cutInfo(batch, c.versions.map((v) => v.file));
            return (
              <CardFace key={c.id} n={from?.n} title={c.name} project={latest.missing ? null : latest.open} href={latest.missing ? undefined : timelineUrl(latest.open)} at={latest.at ?? undefined} version={c.versions.length} info={from?.info ?? {}} frame={batch.frame} pending={latest.missing ? "Drive not connected" : "No picture yet"} status={status ?? (latest.approved && <StatusLine approved />)} menu={menu} />
            );
          }
          return (
            <PictureCard
              key={c.id}
              href={latest.missing ? "#" : timelineUrl(latest.open)}
              onOpen={latest.missing ? () => toast.error("Connect the drive this clip is on to open it") : undefined}
              title={c.name}
              sub={[`v${c.versions.length}`, c.versions.length > 1 && plural(c.versions.length, "version")].filter(Boolean).join(" · ")}
              meta={c.at ? ago(c.at) : undefined}
              thumb={c.thumb}
              note={latest.missing ? "Drive not connected" : undefined}
              approved={latest.approved}
              status={status}
              menu={menu}
            />
          );
        })}
      </div>

      {asking?.kind === "clip-new" && <NewClip project={project} onClose={close} />}
      {asking?.kind === "project" && <EditProject project={project} onClose={close} onSave={(name, client) => (close(), void edit({ op: "project", id, name, client }))} onRemove={() => setAsking({ kind: "remove" })} />}
      {asking?.kind === "remove" && (
        <Dialog title={`Remove “${project.name}”?`} onClose={close} footer={<><button className="le-btn h-8" onClick={close}>Keep it</button><button className="le-btn-primary h-8" onClick={() => void projectsApi.edit({ op: "remove-project", id }).then(() => go("/?home=projects")).catch((e) => toast.error(e.message))}>Remove from home</button></>}>
          <p className="text-[12px] leading-5 text-ink-2">This takes the project off the home screen. Its timelines, exports and footage stay on disk, and opening one of them files it again.</p>
        </Dialog>
      )}
      {asking?.kind === "hidden" && (
        <Dialog title="Hidden files" onClose={close} width="max-w-lg">
          <p className="text-[12px] leading-5 text-ink-2">Working files and anything you hid. They're still on disk.</p>
          <div className="space-y-0.5">
            {project.hidden.map((f) => (
              <div key={f} className="flex h-8 items-center gap-2 text-[12px]">
                <span className="min-w-0 flex-1 truncate text-ink" title={f}>{fileName(f)}</span>
                <a href={timelineUrl(f)} className="le-btn-ghost h-7">Open</a>
                {!/[-.]hooks$/.test(fileName(f)) && <button className="le-btn-ghost h-7" onClick={() => void edit({ op: "unhide", id, file: f })}>Show</button>}
              </div>
            ))}
          </div>
        </Dialog>
      )}
      {clip && asking?.kind === "rename" && <Rename clip={clip} onClose={close} onSave={(name) => (close(), void edit({ op: "clip-name", id, clip: clip.id, name }))} />}
      {clip && asking?.kind === "move" && <Pick title={`Move “${clip.name}” to`} options={others.map((o) => ({ id: o.id, name: o.name, sub: o.client }))} onClose={close} onPick={(to) => (close(), void edit({ op: "clip-move", id, clip: clip.id, to }, "Moved"))} />}
      {clip && asking?.kind === "merge" && (
        <Pick title={`Make “${clip.name}” a version of`} options={project.clips.filter((c) => c !== clip).map((c) => ({ id: c.id, name: c.name, sub: plural(c.versions.length, "version") }))} onClose={close} onPick={(into) => (close(), void edit({ op: "clip-merge", id, clip: clip.id, into }, "Combined"))} />
      )}
      {clip && asking?.kind === "versions" && <Versions clip={clip} onClose={close} onEdit={(e, done) => void edit(e, done)} id={id} />}
    </section>
  );
};

const EditProject: React.FC<{ project: ProjectView; onClose: () => void; onSave: (name: string, client: string) => void; onRemove: () => void }> = ({ project, onClose, onSave, onRemove }) => {
  const [name, setName] = useState(project.name);
  const [client, setClient] = useState(project.client ?? "");
  return (
    <Dialog title="Edit project" onClose={onClose} footer={<><button className="le-btn-ghost mr-auto h-8 text-red-400" onClick={onRemove}>Remove project</button><button className="le-btn h-8" onClick={onClose}>Cancel</button><button className="le-btn-primary h-8" disabled={!name.trim()} onClick={() => onSave(name, client)}>Save</button></>}>
      <label className="block space-y-1.5"><span className="le-label">Name</span><input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="le-input" spellCheck={false} /></label>
      <label className="block space-y-1.5"><span className="le-label">Client</span><input value={client} onChange={(e) => setClient(e.target.value)} className="le-input" spellCheck={false} /></label>
      <div className="space-y-1.5">
        <span className="le-label">Footage</span>
        {project.folders.map((f) => <div key={f} className="truncate text-[12px] text-ink-2" title={f}>{f}</div>)}
      </div>
    </Dialog>
  );
};

const Rename: React.FC<{ clip: ClipView; onClose: () => void; onSave: (name: string) => void }> = ({ clip, onClose, onSave }) => {
  const [name, setName] = useState(clip.name);
  return (
    <Dialog title="Rename video" onClose={onClose} footer={<><button className="le-btn h-8" onClick={onClose}>Cancel</button><button className="le-btn-primary h-8" disabled={!name.trim()} onClick={() => onSave(name)}>Save</button></>}>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && onSave(name)} className="le-input" aria-label="Video name" spellCheck={false} />
    </Dialog>
  );
};

const Pick: React.FC<{ title: string; options: { id: string; name: string; sub: string | null }[]; onClose: () => void; onPick: (id: string) => void }> = ({ title, options, onClose, onPick }) => (
  <Dialog title={title} onClose={onClose}>
    <div className="-mx-2">
      {options.map((o) => (
        <button key={o.id} className="le-row h-9 rounded-app" onClick={() => onPick(o.id)}>
          <span className="min-w-0 flex-1 truncate text-ink">{o.name}</span>
          <span className="shrink-0 text-ink-3">{o.sub}</span>
        </button>
      ))}
    </div>
  </Dialog>
);

// A later round of a step is part of the version before it, so only saved versions can be split or hidden.
const Versions: React.FC<{ clip: ClipView; id: string; onClose: () => void; onEdit: (e: EditOp, done?: string) => void }> = ({ clip, id, onClose, onEdit }) => {
  const saved = clip.versions.filter((v) => !v.redo).length;
  return (
  <Dialog title={clip.name} onClose={onClose} width="max-w-xl">
    <div className="space-y-0.5">
      {clip.versions.map((v) => (
        <div key={v.file} className="flex min-h-9 items-center gap-1 text-[12px]" title={v.open}>
          <a href={v.missing ? undefined : timelineUrl(v.open)} className={`min-w-0 flex-1 truncate ${v.missing ? "text-ink-3" : "text-ink hover:underline"}`}>
            {v.label}
            {v.approved && <span className="ml-2 text-emerald-600">Approved</span>}
            <span className="ml-2 text-ink-3">{v.missing ? "Drive not connected" : v.at && ago(v.at)}</span>
          </a>
          {v.export && (
            <a href={mediaUrl(v.export)} target="_blank" rel="noreferrer" className="le-btn-ghost h-7">
              <Play className="size-3" /> Export
            </a>
          )}
          {saved > 1 && !v.redo && <button className="le-btn-ghost h-7 text-ink-2" onClick={() => onEdit({ op: "version-split", id, clip: clip.id, file: v.file }, "Now its own clip")}>Make its own clip</button>}
          {saved > 1 && !v.redo && <button className="le-btn-ghost h-7 text-ink-2" onClick={() => onEdit({ op: "version-hide", id, clip: clip.id, file: v.file })}>Hide</button>}
        </div>
      ))}
    </div>
  </Dialog>
  );
};

// What a new project needs next: Connie cutting its footage. The editor can't start a Claude session itself,
// so this is the message to paste into one; the hand-over then lands in this project by its footage folder.
const HandToConnie: React.FC<{ project: ProjectView; onBlank: () => void }> = ({ project, onBlank }) => {
  const [copied, setCopied] = useState(false);
  const folder = project.folders[0];
  const message = folder
    ? `Cut a new video for “${project.name}”${project.client ? ` (${project.client})` : ""}. The raw footage is in ${folder}. Hand the cut over to the editor as the project “${project.name}”.`
    : null;
  const copy = async () => {
    await navigator.clipboard.writeText(message!);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="max-w-[640px] rounded-[16px] border border-app-hairline p-6">
      <h3 className="text-[16px] font-semibold">Hand the footage to Connie</h3>
      {message ? (
        <>
          <p className="mt-1 text-[13.5px] leading-[1.5] text-ink-2">Paste this into Claude Code. Connie listens to the footage, asks you to pick a hook, and the first cut shows up here, ready for your comments.</p>
          <p className="mt-2 text-[12.5px] leading-[1.5] text-ink-3">Open the Claude app, go to its Code tab and start a new session (or type <code className="rounded bg-app-well px-1">claude</code> in Terminal). Keep that window open: it's where Connie works.</p>
          <div className="mt-4 rounded-[12px] bg-app-well p-4 text-[13.5px] leading-[1.55]">{message}</div>
          <div className="mt-4 flex items-center gap-2">
            <button className="le-btn-primary h-9 rounded-[10px] px-4 text-[13px]" onClick={() => void copy()}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? "Copied" : "Copy message"}
            </button>
            <button className="le-btn-ghost h-9 text-[13px]" onClick={onBlank}>
              Or start a blank video
            </button>
          </div>
        </>
      ) : (
        <p className="mt-1 text-[13.5px] text-ink-2">This project has no footage folder. Edit the project, or make a new one from the folder your footage is in.</p>
      )}
    </div>
  );
};
