// A poster with a name under it: projects on the home screen, videos inside a project.
// The whole card opens the thing; the menu sits on top of the picture.
import { Film } from "lucide-react";
import React from "react";
import { Thumb } from "../thumb";

export const CARD_GRID = "grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-4 gap-y-6";

// "Waiting on you" or on Connie, with the step it is at. Status comes from the Director conversation.
export const StatusLine: React.FC<{ step?: string; waiting?: string | null; approved?: boolean }> = ({ step, waiting, approved }) => (
  <span className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px]">
    {(step || approved) && <span className="rounded-[6px] bg-app-well px-1.5 py-0.5 font-medium text-ink">{approved ? "Approved" : step}</span>}
    {waiting && (
      <span className="flex items-center gap-1.5 text-ink">
        <span className="size-1.5 rounded-full bg-app-accent" />
        Waiting on {waiting}
      </span>
    )}
  </span>
);

export const PictureCard: React.FC<{
  href: string;
  onOpen?: () => void; // in-app navigation; a modified click still follows href
  title: string;
  sub?: string;
  meta?: string;
  thumb: string | null;
  note?: string;
  approved?: boolean;
  status?: React.ReactNode;
  menu?: React.ReactNode;
}> = ({ href, onOpen, title, sub, meta, thumb, note, approved, status, menu }) => (
  <div className="group relative">
    <a
      href={href}
      onClick={(e) => {
        if (!onOpen || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        onOpen();
      }}
      className="block"
    >
      <span className="relative block aspect-[4/3] overflow-hidden rounded-[12px] bg-app-well transition-[filter] group-hover:brightness-[0.97]">
        {thumb ? (
          <Thumb src={thumb} fit="cover" />
        ) : (
          <span className="absolute inset-0 grid place-items-center bg-[repeating-linear-gradient(135deg,transparent_0_10px,rgba(0,0,0,0.025)_10px_20px)] text-ink-3">
            <Film className="size-5" />
          </span>
        )}
        {note && <span className="absolute bottom-2 left-2 rounded-[6px] bg-black/70 px-1.5 py-0.5 text-[11px] text-white">{note}</span>}
      </span>
      <span className="block pt-2.5">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-5 text-ink" title={title}>
            {title}
          </span>
          <span className="shrink-0 text-[12px] tabular-nums text-ink-3">{meta}</span>
        </span>
        <span className="block truncate text-[12.5px] leading-5 text-ink-2">{sub || " "}</span>
        {status ?? (approved && <StatusLine approved />)}
      </span>
    </a>
    {menu && <div className="absolute right-2 top-2">{menu}</div>}
  </div>
);
