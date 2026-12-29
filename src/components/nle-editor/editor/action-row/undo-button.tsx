import { useCallback } from "react";
import { UndoIcon } from "../icons/undo";
import { clsx } from "../utils/clsx";
import { useCanUseUndoStack, useWriteContext } from "../utils/use-context";

export const UndoButton = () => {
  const { undo } = useWriteContext();
  const { canUndo } = useCanUseUndoStack();

  const handleUndo = useCallback(() => {
    undo();
  }, [undo]);

  return (
    <button
      className={clsx(
        "editor-starter-focus-ring flex size-7 items-center justify-center rounded-[var(--editor-control-radius)] text-ink-2 transition-colors",
        !canUndo && "opacity-40",
        canUndo && "hover:bg-black/10 hover:text-ink",
      )}
      title="Undo (Ctrl+Z / Cmd+Z)"
      onClick={handleUndo}
      disabled={!canUndo}
      aria-label="Undo (Ctrl+Z / Cmd+Z)"
    >
      <UndoIcon />
    </button>
  );
};
