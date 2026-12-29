// The editor's right column: Details (the Inspector) and Comments as tabs. Selecting a timeline item shows Details; M or a ruler pin
// shows Comments.
import type { PlayerRef } from "@remotion/player";
import React, { useEffect, useState } from "react";
import { INSPECTOR_WIDTH, Inspector } from "@/components/nle-editor/editor/inspector/inspector";
import { useFullState } from "@/components/nle-editor/editor/utils/use-context";
import { CommentsPanel, onOpenComments } from "./comments";

type Tab = "details" | "comments";
const STORE = "local-editor:right-tab";

export const RightPanel: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  const [tab, setTabState] = useState<Tab>(() => (localStorage.getItem(STORE) === "comments" ? "comments" : "details"));
  const setTab = (t: Tab) => {
    setTabState(t);
    localStorage.setItem(STORE, t);
  };
  const { selectedItems, undoableState } = useFullState();
  const open = (undoableState.comments ?? []).filter((c) => !c.resolved).length;

  useEffect(() => onOpenComments(() => setTab("comments")), []);
  useEffect(() => {
    if (selectedItems.length > 0) setTab("details");
  }, [selectedItems]);

  return (
    <div className="flex h-full shrink-0 flex-col border-l border-app-hairline bg-editor-starter-panel" style={{ width: INSPECTOR_WIDTH }}>
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-app-hairline px-2">
        {(["details", "comments"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={`flex h-6 items-center gap-1.5 rounded-app px-2.5 text-[12px] font-medium transition-colors ${
              tab === t ? "bg-app-raised text-ink" : "text-ink-2 hover:bg-black/[0.05] hover:text-ink"
            }`}
          >
            {t === "details" ? "Details" : "Comments"}
            {t === "comments" && open > 0 && (
              <span className="rounded-full bg-app-accent px-1.5 text-[10px] font-semibold leading-4 text-white">{open}</span>
            )}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {tab === "details" ? <Inspector width="100%" /> : <CommentsPanel playerRef={playerRef} />}
      </div>
    </div>
  );
};
