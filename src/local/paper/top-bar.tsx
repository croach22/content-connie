// The top bar of an open video, in both views: home, where this video sits (project / video / version menu),
// the Director–Editor switch, and the view's own actions on the right.
import { Check, ChevronDown, Play } from "lucide-react";
import React, { useEffect, useState } from "react";
import { getProjectName, getProjectPath } from "../project-api";
import { mediaUrl, projectsApi, projectUrl, timelineUrl, type ProjectView } from "../projects/api";
import { Mark } from "./mark";

export type EditorView = "director" | "editor";

const useAround = () => {
  const current = getProjectPath() ?? "";
  const [around, setAround] = useState<{ project: ProjectView; clip: string | null } | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => void projectsApi.around(current).then(setAround).catch(() => {}).finally(() => setReady(true)), [current]);
  const project = around?.project;
  const clip = project?.clips.find((c) => c.id === around?.clip);
  const version = clip?.versions.find((v) => v.steps.includes(current));
  return { current, project, clip, version, ready };
};

const VersionMenu: React.FC = () => {
  const { current, project, clip, version } = useAround();
  const [open, setOpen] = useState(false);
  const others = project?.clips.filter((c) => c !== clip) ?? [];
  const row = "flex h-8 w-full items-center gap-2 rounded-app px-2.5 text-left text-[13px] hover:bg-black/[0.04]";
  // Versions are numbered by their place in the clip (newest first): file names vary too much to read one.
  const nth = (vs: { file: string }[], v?: { file: string }) => `v${v ? vs.length - vs.indexOf(v) : 1}`;
  const label = clip ? nth(clip.versions, version) : "v1";
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={current} className="flex h-7 items-center gap-1 rounded-app px-2 text-[13px] font-semibold text-ink hover:bg-black/[0.05]">
        {label}
        <ChevronDown className="size-3.5 text-ink-3" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-9 z-50 max-h-[70vh] w-80 overflow-y-auto rounded-app-card border border-app-hairline bg-white p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.08)]">
            <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium text-ink-3">Versions</div>
            {clip?.versions.map((v, i) => (
              <div key={v.file} className="flex items-center">
                <a href={v.missing ? undefined : timelineUrl(v.open)} className={`${row} min-w-0 flex-1 ${v === version ? "font-medium text-ink" : "text-ink-2"}`} title={v.open}>
                  <span className="w-6 shrink-0">{nth(clip.versions, v)}</span>
                  <span className="min-w-0 truncate text-[12px] text-ink-3">{v.label}</span>
                  {i === 0 && <span className="shrink-0 text-[11px] text-ink-3">Latest</span>}
                  {v.approved && <span className="shrink-0 text-[11px] text-ink-3">Approved</span>}
                  {v === version && <Check className="ml-auto size-3.5 shrink-0 text-app-accent" />}
                </a>
                {v.export && (
                  <a href={mediaUrl(v.export)} target="_blank" rel="noreferrer" className="le-btn-ghost mr-1 h-7 shrink-0 text-[11px]" title="Play the exported MP4">
                    <Play className="size-3" /> MP4
                  </a>
                )}
              </div>
            ))}
            {!clip && <div className="px-2.5 py-2 text-[12px] text-ink-2">This timeline isn't in a project yet.</div>}
            {others.length > 0 && <div className="mt-1 border-t border-app-hairline px-2.5 pb-1 pt-2 text-[11px] font-medium text-ink-3">Other videos in {project!.name}</div>}
            {others.map((c) => (
              <a key={c.id} href={c.versions[0].missing ? undefined : timelineUrl(c.versions[0].open)} className={`${row} text-ink-2`}>
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                <span className="shrink-0 text-[11px] text-ink-3">{nth(c.versions, c.versions[0])}</span>
              </a>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

const Crumbs: React.FC = () => {
  const { project, clip, ready } = useAround();
  // A one-video project is that video, so its name is enough.
  const single = project && project.clips.length <= 1;
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-[14px]">
      <a href={project ? projectUrl(project.id) : "/"} className="min-w-0 truncate text-ink-2 hover:text-ink">
        {project?.name ?? (ready ? getProjectName() : "")}
      </a>
      {clip && !single && (
        <>
          <span className="text-ink-3">/</span>
          <span className="min-w-0 truncate font-medium text-ink">{clip.name}</span>
        </>
      )}
      <span className="text-ink-3">/</span>
      <VersionMenu />
    </div>
  );
};

export const ViewSwitch: React.FC<{ view: EditorView; onChange: (v: EditorView) => void }> = ({ view, onChange }) => (
  <div className="flex rounded-[12px] bg-app-raised p-[3px] text-[13px] font-medium" role="tablist">
    {(["director", "editor"] as const).map((v) => (
      <button
        key={v}
        type="button"
        role="tab"
        aria-selected={view === v}
        onClick={() => onChange(v)}
        className={`h-8 rounded-[9px] px-4 capitalize transition-colors ${view === v ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-ink-2 hover:text-ink"}`}
      >
        {v}
      </button>
    ))}
  </div>
);

export const TopBar: React.FC<{ view: EditorView; onView: (v: EditorView) => void; left?: React.ReactNode; right: React.ReactNode }> = ({ view, onView, left, right }) => (
  <header className="grid h-[60px] shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 px-3">
    <div className="flex min-w-0 items-center gap-3">
      <a href="/?home=projects" title="All projects" className="shrink-0">
        <Mark />
      </a>
      <Crumbs />
      {left}
    </div>
    <ViewSwitch view={view} onChange={onView} />
    <div className="flex min-w-0 items-center justify-end gap-2">{right}</div>
  </header>
);
