// Header pill that says what the local server is busy with (/api/jobs): the serial queue
// (filmstrips, waveforms, proxies, Whisper, renders) and lighter work (thumbnails, folder reads).
// Hidden when idle; appears only after 300 ms so quick work doesn't flash it.
import { Loader2 } from "lucide-react";
import React, { useEffect, useState } from "react";

type Job = { kind: string; label: string; file: string; progress?: number; stage?: string };
type Jobs = { current: (Job & { since: number }) | null; queued: Job[]; background: { kind: string; count: number; label: string }[] };

const SHOW_AFTER = 300;
const HIDE_AFTER = 800;

const useJobs = () => {
  const [jobs, setJobs] = useState<Jobs | null>(null);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        if (!document.hidden) {
          const j = (await fetch("/api/jobs").then((r) => r.json())) as Jobs;
          if (alive) setJobs(j);
        }
      } catch {}
      if (alive) timer = setTimeout(() => void tick(), 1000);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);
  return jobs;
};

const isBusy = (j: Jobs | null) => !!j && (j.current != null || j.queued.length > 0 || j.background.length > 0);

const headline = (j: Jobs) => {
  if (j.current) {
    const pct = j.current.kind === "export" && j.current.progress ? ` ${j.current.progress}%` : "";
    return `${j.current.label}${pct}${j.current.file ? ` · ${j.current.file}` : ""}`;
  }
  const b = j.background[0];
  return b ? b.label : "Working";
};

const elapsed = (since: number) => {
  const s = Math.max(0, Math.round((Date.now() - since) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

export const ActivityPill: React.FC = () => {
  const jobs = useJobs();
  const busy = isBusy(jobs);
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setShown(busy), busy ? SHOW_AFTER : HIDE_AFTER);
    return () => clearTimeout(t);
  }, [busy]);
  useEffect(() => {
    if (!shown) setOpen(false);
  }, [shown]);

  if (!shown || !jobs) return null;
  const waiting = jobs.queued.length;
  // Group the queue by what it is, so 30 filmstrips read as one line.
  const groups = jobs.queued.reduce<Record<string, number>>((acc, q) => ((acc[q.label] = (acc[q.label] ?? 0) + 1), acc), {});

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 max-w-[320px] items-center gap-2 rounded-full border border-app-hairline-strong bg-app-surface px-2.5 text-[11px] text-ink-2 transition-colors hover:bg-app-raised hover:text-ink"
        title="What's running in the background"
      >
        <Loader2 className="size-3.5 shrink-0 animate-spin text-app-accent" />
        <span className="min-w-0 truncate">{busy ? headline(jobs) : "Done"}</span>
        {waiting > 0 && <span className="shrink-0 tabular-nums text-ink-3">+{waiting} waiting</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-9 z-50 w-80 overflow-hidden rounded-app-card border border-app-hairline-strong bg-app-raised py-1 text-[12px] shadow-xl">
            <div className="px-3 py-1.5 text-[11px] text-ink-3">Heavy work runs one job at a time to keep the Mac responsive.</div>
            {jobs.current && (
              <div className="flex items-center gap-2 px-3 py-1.5">
                <Loader2 className="size-3.5 shrink-0 animate-spin text-app-accent" />
                <span className="min-w-0 flex-1 truncate text-ink">
                  {jobs.current.label}
                  {jobs.current.file && <span className="text-ink-2"> · {jobs.current.file}</span>}
                </span>
                <span className="shrink-0 tabular-nums text-ink-3">
                  {jobs.current.kind === "export" ? `${jobs.current.progress ?? 0}%` : elapsed(jobs.current.since)}
                </span>
              </div>
            )}
            {jobs.background.map((b) => (
              <div key={b.kind} className="flex items-center gap-2 px-3 py-1.5 text-ink-2">
                <Loader2 className="size-3.5 shrink-0 animate-spin text-ink-3" />
                <span className="flex-1">{b.label}</span>
                {b.count > 1 && <span className="tabular-nums text-ink-3">{b.count}</span>}
              </div>
            ))}
            {Object.entries(groups).map(([label, n]) => (
              <div key={label} className="flex items-center gap-2 px-3 py-1.5 text-ink-2">
                <span className="size-3.5 shrink-0" />
                <span className="flex-1">{label}</span>
                <span className="tabular-nums text-ink-3">{n} waiting</span>
              </div>
            ))}
            {!busy && <div className="px-3 py-1.5 text-ink-2">All done.</div>}
          </div>
        </>
      )}
    </div>
  );
};
