import { Link2, Link2Off } from "lucide-react";
import { useCallback, useEffect } from "react";
import { toggleLinkedSelection } from "../state/actions/toggle-linked-selection";
import { isEventTargetInputElement } from "../utils/is-event-target-input-element";
import { toggleLink } from "../utils/linking";
import { useFullState, useWriteContext } from "../utils/use-context";

/**
 * Toolbar switch for linked selection, and the home of its two shortcuts:
 * Shift+L flips the switch, Cmd/Ctrl+L links or unlinks the selected clips.
 */
export function LinkedSelectionToggle() {
  const { setState } = useWriteContext();
  const { isLinkedSelectionEnabled } = useFullState();

  const handleToggle = useCallback(() => {
    setState({ update: toggleLinkedSelection, commitToUndoStack: false });
  }, [setState]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEventTargetInputElement(e) || e.code !== "KeyL" || e.altKey) {
        return;
      }

      if (e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleToggle();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && !e.shiftKey) {
        e.preventDefault();
        setState({
          update: (state) => toggleLink(state, state.selectedItems),
          commitToUndoStack: true,
        });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleToggle, setState]);

  const Icon = isLinkedSelectionEnabled ? Link2 : Link2Off;
  const label = isLinkedSelectionEnabled
    ? "Linked selection is on: a clip and its linked sound select, move, trim and delete together. Option-click takes one clip."
    : "Linked selection is off: every clip is picked on its own.";

  return (
    <button
      onClick={handleToggle}
      className={`editor-starter-focus-ring flex items-center justify-center p-2 ${
        isLinkedSelectionEnabled ? "text-blue-500" : "text-ink-2"
      }`}
      title={`${label} (Shift+L)`}
      aria-label="Linked selection"
      aria-pressed={isLinkedSelectionEnabled}
      aria-keyshortcuts="Shift+KeyL"
    >
      <Icon className="size-4" />
    </button>
  );
}
