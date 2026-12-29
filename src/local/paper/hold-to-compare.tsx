// Hold V to see the version before this one in the player; let go to come back. The swap never reaches
// the undo stack or the file: autosave is blocked while V is down, and the exact state comes back on release.
import { addAutoSaveBlocker } from "@/components/nle-editor/editor/state/auto-save-guard";
import type { EditorState } from "@/components/nle-editor/editor/state/types";
import { isEventTargetInputElement } from "@/components/nle-editor/editor/utils/is-event-target-input-element";
import { useCurrentStateAsRef, useWriteContext } from "@/components/nle-editor/editor/utils/use-context";
import React, { useEffect, useRef, useState } from "react";
import { getProjectPath } from "../project-api";
import { hydrateState, type ProjectFile } from "../project-format";
import { projectsApi } from "../projects/api";

type Before = { path: string };

// The file saved just before this one for the same video: the previous step, or the previous round's last step.
const useVersionBefore = (): Before | null => {
  const [before, setBefore] = useState<Before | null>(null);
  useEffect(() => {
    const current = getProjectPath() ?? "";
    void projectsApi
      .around(current)
      .then((a) => {
        const clip = a?.project.clips.find((c) => c.id === a.clip);
        const files = (clip?.versions ?? []).slice().reverse().flatMap((v) => v.steps);
        const i = files.indexOf(current);
        setBefore(i > 0 ? { path: files[i - 1] } : null);
      })
      .catch(() => {});
  }, []);
  return before;
};

export const HoldToCompare: React.FC = () => {
  const before = useVersionBefore();
  const { setState } = useWriteContext();
  const write = useRef(setState);
  write.current = setState;
  const stateRef = useCurrentStateAsRef();
  const [showing, setShowing] = useState(false);
  const held = useRef<{ saved: EditorState; release: () => void } | null>(null);

  useEffect(() => {
    if (!before) return;
    let loaded: EditorState["undoableState"] | null = null;
    const down = async (e: KeyboardEvent) => {
      const saved = stateRef.current;
      if (e.code !== "KeyV" || e.repeat || e.metaKey || e.ctrlKey || e.altKey || isEventTargetInputElement(e) || held.current || !saved) return;
      held.current = { saved, release: addAutoSaveBlocker() };
      if (!loaded) {
        const res = await fetch(`/api/project?path=${encodeURIComponent(before.path)}`);
        if (!res.ok) return void up();
        loaded = hydrateState((JSON.parse(await res.text()) as ProjectFile).state, location.origin);
      }
      if (!held.current) return; // let go while it loaded
      const prev = loaded;
      write.current({
        commitToUndoStack: false,
        update: (s) => ({
          ...s,
          undoableState: prev,
          selectedItems: [],
          assetStatus: { ...s.assetStatus, ...Object.fromEntries(Object.keys(prev.assets).filter((id) => !s.assetStatus[id]).map((id) => [id, { type: "uploaded" as const }])) },
        }),
      });
      setShowing(true);
    };
    const up = (e?: KeyboardEvent) => {
      if ((e && e.code !== "KeyV") || !held.current) return;
      const { saved, release } = held.current;
      held.current = null;
      write.current({ commitToUndoStack: false, update: (s) => ({ ...s, undoableState: saved.undoableState, selectedItems: saved.selectedItems, assetStatus: saved.assetStatus }) });
      setShowing(false);
      // Autosave re-checks once the restored state has rendered; it matches the last save, so nothing is written.
      requestAnimationFrame(release);
    };
    const blur = () => up();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      up();
    };
  }, [before, stateRef]);

  if (!showing) return null;
  return (
    <div className="pointer-events-none fixed left-1/2 top-[70px] z-[120] -translate-x-1/2 rounded-full bg-ink px-3 py-1 text-[12px] font-medium text-white shadow" role="status">
      Showing the version before · let go of V to come back
    </div>
  );
};
