import { useCallback } from "react";
import { MagnetIcon } from "../icons/magnet";
import { toggleSnapping } from "../state/actions/toggle-snapping";
import { saveSnappingEnabled } from "../state/snapping-persistance";
import { useFullState, useWriteContext } from "../utils/use-context";

export function SnappingToggle() {
  const writeContext = useWriteContext();
  const { isSnappingEnabled } = useFullState();

  const handleToggle = useCallback(() => {
    writeContext.setState({
      update: (state) => {
        const newState = toggleSnapping(state);
        saveSnappingEnabled(newState.isSnappingEnabled);
        return newState;
      },
      commitToUndoStack: false,
    });
  }, [writeContext]);

  return (
    <button
      onClick={handleToggle}
      className="editor-starter-focus-ring flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--editor-control-radius)] px-2 text-[12px] text-ink-2 transition-colors hover:bg-black/[0.06] hover:text-ink"
      title={`${isSnappingEnabled ? "Disable Snapping" : "Enable Snapping"} (Shift+M)`}
      aria-label={isSnappingEnabled ? "Disable Snapping" : "Enable Snapping"}
      aria-pressed={isSnappingEnabled}
      aria-keyshortcuts="Shift+KeyM"
    >
      <MagnetIcon
        className={`w-[13px] ${isSnappingEnabled ? "text-app-accent" : ""}`}
      />
      <span className={isSnappingEnabled ? "font-medium text-ink" : ""}>
        Snap
      </span>
      <span className="text-ink-3">{isSnappingEnabled ? "on" : "off"}</span>
    </button>
  );
}
