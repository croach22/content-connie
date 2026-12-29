import { useCallback } from "react";
import { RedoIcon } from "../icons/redo";
import { clsx } from "../utils/clsx";
import { useCanUseUndoStack, useWriteContext } from "../utils/use-context";

export const RedoButton = () => {
  const { redo } = useWriteContext();
  const { canRedo } = useCanUseUndoStack();

  const handleRedo = useCallback(() => {
    redo();
  }, [redo]);

  return (
    <button
      className={clsx(
        "editor-starter-focus-ring flex size-7 items-center justify-center rounded-[var(--editor-control-radius)] text-ink-2 transition-colors",
        !canRedo && "opacity-40",
        canRedo && "hover:bg-black/10 hover:text-ink",
      )}
      disabled={!canRedo}
      title="Redo (Ctrl+Y / Cmd+Shift+Z)"
      onClick={handleRedo}
      aria-label="Redo"
    >
      <RedoIcon />
    </button>
  );
};
