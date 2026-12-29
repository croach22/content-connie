// One clip as a card: thumbnail, title, version, length, status and open-note count.
// It only draws what it is given, so a client page can pass public values and nothing else shows.
import { MessageSquare } from "lucide-react";
import React from "react";
import { clock } from "./format";
import { StatusChip, type Stage } from "./status-chip";
import { Tap } from "./tap";
import { VersionBadge } from "./version-badge";

export const ClipCard: React.FC<{
  title: string;
  stage: Stage;
  statusLabel?: string;
  thumb?: string | null;
  version?: string | null;
  draft?: boolean;
  versions?: number;
  duration?: number | null;
  openNotes?: number;
  meta?: string;
  selected?: boolean;
  href?: string;
  onClick?: () => void;
  action?: React.ReactNode;
}> = ({ title, stage, statusLabel, thumb, version, draft, versions, duration, openNotes = 0, meta, selected, href, onClick, action }) => (
  <div className={`overflow-hidden rounded-app-card border bg-app-surface transition-colors hover:border-app-hairline-strong ${selected ? "border-app-accent" : "border-app-hairline"}`}>
    <Tap href={href} onClick={onClick} className="relative block aspect-video w-full bg-app-well text-left">
      {thumb && <img src={thumb} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />}
      {version && <VersionBadge label={version} draft={draft} stack={versions} className="absolute right-2 top-2" />}
      {duration != null && <span className="absolute bottom-2 right-2 rounded-[3px] bg-black/70 px-1.5 py-px font-mono text-[10.5px] text-white">{clock(duration)}</span>}
    </Tap>
    <div className="space-y-2 p-3">
      <Tap href={href} onClick={onClick} className="line-clamp-2 block text-left text-[12.5px] font-semibold leading-snug text-ink hover:underline">
        {title}
      </Tap>
      {meta && <div className="truncate text-[11px] text-ink-3">{meta}</div>}
      <div className="flex items-center gap-2">
        <StatusChip stage={stage} label={statusLabel} />
        {openNotes > 0 && (
          <span className="inline-flex items-center gap-1 text-[11px] text-amber-600" title={`${openNotes} open note${openNotes === 1 ? "" : "s"}`}>
            <MessageSquare className="size-3" />
            {openNotes}
          </span>
        )}
        <span className="flex-1" />
        {action}
      </div>
    </div>
  </div>
);
