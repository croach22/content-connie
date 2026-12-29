// Editor: every layer. The tool rail and its pane on the left, the player in the middle with the panel switcher
// at its top-right edge, the right panel (Agent or Details, or hidden) and the timeline full width underneath.
import type { PlayerRef } from "@remotion/player";
import { MessageSquare, PanelRightClose, PanelRightOpen, SlidersHorizontal } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { Canvas } from "@/components/nle-editor/editor/canvas/canvas";
import { Inspector } from "@/components/nle-editor/editor/inspector/inspector";
import { TimelineToolbar, ViewerTransport } from "@/components/nle-editor/editor/playback-controls";
import { TimelineResizer } from "@/components/nle-editor/editor/timeline-resizer";
import { Timeline } from "@/components/nle-editor/editor/timeline/timeline";
import { TimelineContainer } from "@/components/nle-editor/editor/timeline/timeline-container";
import { useFps, useFullState, useLoop } from "@/components/nle-editor/editor/utils/use-context";
import { onOpenComments } from "../comments";
import { useFrame, usePlayerReady } from "../director/director-view";
import { useDirector } from "../director/provider";
import { LeftTools } from "../left-tools";
import { AgentPanel, type AgentHandle } from "./agent-panel";

type Panel = "agent" | "details" | "hidden";
const STORE = "connie:editor-panel";
export const CARD = "rounded-[16px] border border-app-hairline bg-white";

const Switcher: React.FC<{ panel: Panel; onPanel: (p: Panel) => void; waiting: boolean }> = ({ panel, onPanel, waiting }) => {
  const btn = (on: boolean) => `relative grid size-8 place-items-center rounded-[10px] transition-colors ${on ? "bg-app-accent text-white" : "text-ink-2 hover:bg-black/[0.05] hover:text-ink"}`;
  return (
    <div className="absolute right-0 top-0 z-30 flex flex-col gap-1 rounded-[14px] border border-app-hairline bg-white p-1 shadow-[0_8px_30px_rgba(0,0,0,0.06)]">
      <button type="button" title="Agent" aria-pressed={panel === "agent"} onClick={() => onPanel("agent")} className={btn(panel === "agent")}>
        <MessageSquare className="size-4" />
        {waiting && panel !== "agent" && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-app-accent" />}
      </button>
      <button type="button" title="Details" aria-pressed={panel === "details"} onClick={() => onPanel("details")} className={btn(panel === "details")}>
        <SlidersHorizontal className="size-4" />
      </button>
      <span className="mx-1.5 my-0.5 h-px bg-app-hairline" />
      <button type="button" title={panel === "hidden" ? "Show the panel" : "Hide the panel"} onClick={() => onPanel(panel === "hidden" ? "agent" : "hidden")} className={btn(false)}>
        {panel === "hidden" ? <PanelRightOpen className="size-4" /> : <PanelRightClose className="size-4" />}
      </button>
    </div>
  );
};

export const EditorView: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  const loop = useLoop();
  const { fps } = useFps();
  const { selectedItems } = useFullState();
  const { drafts, messages } = useDirector();
  const ready = usePlayerReady(playerRef);
  const frame = useFrame(playerRef, ready);
  const agent = useRef<AgentHandle>(null);
  const [panel, setPanelState] = useState<Panel>(() => (localStorage.getItem(STORE) as Panel) || "agent");
  const setPanel = (p: Panel) => (setPanelState(p), localStorage.setItem(STORE, p));
  // Selecting an item shows its Details; a comment pin or M goes to the Agent, where comments wait to be sent.
  useEffect(() => {
    if (selectedItems.length > 0 && panel === "agent") setPanel("details");
  }, [selectedItems]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onOpenComments((req) => (setPanel("agent"), req.focusInput && setTimeout(() => agent.current?.focus(), 0))), []);
  const waiting = drafts.length > 0 || messages.at(-1)?.by === "claude";

  return (
    <div className="flex min-h-0 w-full flex-1 gap-2.5 px-3 pb-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 gap-2.5">
          <LeftTools playerRef={playerRef} />
          <div className="relative flex min-w-0 flex-1 flex-col">
            <div className="relative flex min-h-0 flex-1 pr-12">
              <Canvas playerRef={playerRef} loop={loop} />
              <Switcher panel={panel} onPanel={setPanel} waiting={waiting} />
            </div>
            <div className="mx-auto w-full max-w-[560px] pr-12">
              <ViewerTransport playerRef={playerRef} />
            </div>
          </div>
        </div>
        <TimelineResizer />
        <div className={`${CARD} shrink-0 overflow-hidden`}>
          <TimelineToolbar playerRef={playerRef} />
          <TimelineContainer playerRef={playerRef}>
            <Timeline playerRef={playerRef} />
          </TimelineContainer>
        </div>
      </div>
      {panel !== "hidden" && (
        <aside className={`${CARD} w-[392px] shrink-0 overflow-hidden`}>
          {panel === "agent" ? <AgentPanel ref={agent} frame={frame} fps={fps} onSeek={(f) => (playerRef.current?.pause(), playerRef.current?.seekTo(f))} /> : <Inspector width="100%" />}
        </aside>
      )}
    </div>
  );
};
