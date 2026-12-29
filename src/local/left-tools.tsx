// The editor's left side: a rail of labelled tools and the open tool's pane, each a card on the canvas.
// Clicking the open tool again closes the pane.
import type { PlayerRef } from "@remotion/player";
import { AudioLines, CaptionsIcon, FileText, Image, PlaySquare, Stamp } from "lucide-react";
import React, { useState } from "react";
import { CaptionsPanel } from "./captions-panel";
import { MediaTab } from "./media-tab";
import { ShelfPanel } from "./shelf-panel";
import { TranscriptPanel } from "./transcript-panel";

type Tool = "media" | "transcript" | "captions" | "graphics" | "sounds" | "brand";
const TOOLS: { id: Tool; label: string; icon: React.ComponentType<{ className?: string }>; width: number }[] = [
  { id: "media", label: "Media", icon: PlaySquare, width: 360 },
  { id: "transcript", label: "Transcript", icon: FileText, width: 460 },
  { id: "captions", label: "Captions", icon: CaptionsIcon, width: 360 },
  { id: "graphics", label: "Graphics", icon: Image, width: 340 },
  { id: "sounds", label: "Sounds", icon: AudioLines, width: 320 },
  { id: "brand", label: "Brand", icon: Stamp, width: 320 },
];
const STORE = "local-editor:tool";

export const LeftTools: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  const [open, setOpen] = useState<Tool | null>(() => {
    const saved = localStorage.getItem(STORE);
    return saved === "none" ? null : TOOLS.some((t) => t.id === saved) ? (saved as Tool) : null;
  });
  const pick = (t: Tool) => {
    const next = open === t ? null : t;
    setOpen(next);
    localStorage.setItem(STORE, next ?? "none");
  };
  const tool = TOOLS.find((t) => t.id === open);

  return (
    <div className="flex h-full shrink-0 gap-2.5">
      <nav className="flex w-[76px] shrink-0 flex-col gap-1 overflow-y-auto rounded-[16px] [scrollbar-width:none] border border-app-hairline bg-white px-1.5 py-2.5">
        {TOOLS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => pick(id)}
            aria-pressed={open === id}
            title={label}
            className={`flex h-14 w-full shrink-0 flex-col items-center justify-center gap-1.5 rounded-[10px] transition-colors ${open === id ? "bg-app-raised text-ink" : "text-ink-2 hover:bg-black/[0.04] hover:text-ink"}`}
          >
            <Icon className={`size-[18px] ${open === id ? "text-app-accent" : ""}`} />
            <span className="text-[11.5px] font-medium leading-none">{label}</span>
          </button>
        ))}
      </nav>
      {tool && (
        <section style={{ width: tool.width }} className="flex h-full min-h-0 flex-col overflow-hidden rounded-[16px] border border-app-hairline bg-white">
          {/* Transcript and Captions bring their own title bars. */}
          {open !== "transcript" && open !== "captions" && <header className="flex h-12 shrink-0 items-center px-4 text-[15px] font-semibold">{tool.label}</header>}
          <div className="min-h-0 flex-1">
            {open === "media" && <MediaTab playerRef={playerRef} />}
            {open === "captions" && <CaptionsPanel playerRef={playerRef} />}
            {open === "graphics" && <ShelfPanel kind="pictures" playerRef={playerRef} />}
            {open === "sounds" && <ShelfPanel kind="sounds" playerRef={playerRef} />}
            {open === "brand" && <ShelfPanel kind="brand" playerRef={playerRef} />}
            {open === "transcript" && <TranscriptPanel playerRef={playerRef} />}
          </div>
        </section>
      )}
    </div>
  );
};
