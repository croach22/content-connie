import { Anchor } from "lucide-react";
import { useCallback } from "react";
import { toggleLinkage } from "../state/actions/toggle-linkage";
import { useFullState, useWriteContext } from "../utils/use-context";

// Toolbar switch for Linkage. On: text, captions and B-roll follow the
// main-track clip their start sits over. Off: they keep their own time.
export function LinkageToggle() {
  const { setState } = useWriteContext();
  const { isLinkageEnabled } = useFullState();

  const handleToggle = useCallback(() => {
    setState({ update: toggleLinkage, commitToUndoStack: false });
  }, [setState]);

  const label = isLinkageEnabled
    ? "Linkage is on: items on other tracks move, and are deleted, with the main-track clip they start over. Music keeps its own time."
    : "Linkage is off: items on other tracks stay where they are when main-track clips change. Captions still follow the speech.";

  return (
    <button
      onClick={handleToggle}
      className="editor-starter-focus-ring flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--editor-control-radius)] px-2 text-[12px] text-ink-2 transition-colors hover:bg-black/[0.06] hover:text-ink"
      title={label}
      aria-label="Linkage"
      aria-pressed={isLinkageEnabled}
    >
      <Anchor
        className={`size-3.5 ${isLinkageEnabled ? "text-app-accent" : ""}`}
      />
      <span className={isLinkageEnabled ? "font-medium text-ink" : ""}>
        Keep with A-roll
      </span>
      <span className="text-ink-3">{isLinkageEnabled ? "on" : "off"}</span>
    </button>
  );
}
