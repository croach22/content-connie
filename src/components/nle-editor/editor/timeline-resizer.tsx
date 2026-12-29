import { useCallback, useMemo } from "react";
import {
  forceSpecificCursor,
  stopForcingSpecificCursor,
} from "./force-specific-cursor";
import {
  getMaxTimelineHeight,
  getMinTimelineHeight,
  saveTimelineHeight,
} from "./state/timeline-height-persistance";
import { clamp } from "./utils/clamp";
import { isLeftClick } from "./utils/is-left-click";
import { useCurrentStateAsRef, useWriteContext } from "./utils/use-context";
import { Z_INDEX_TIMELINE_RESIZER } from "./z-indices";

const RESIZER_HEIGHT = 5;

export const TimelineResizer = () => {
  const state = useCurrentStateAsRef();
  const { setState } = useWriteContext();

  const style = useMemo((): React.CSSProperties => {
    return {
      transformOrigin: "bottom",
      cursor: "row-resize",
      height: RESIZER_HEIGHT,
      zIndex: Z_INDEX_TIMELINE_RESIZER,
    };
  }, []);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!isLeftClick(e)) {
        return;
      }

      const initialY = e.clientY;
      const currentState = state.current;
      if (!currentState) {
        return;
      }

      const initialHeight = currentState.timelineHeight;

      forceSpecificCursor("row-resize");

      let rafId = 0;
      let pendingHeight = initialHeight;

      const flush = () => {
        rafId = 0;
        setState({
          update: (prev) => {
            if (pendingHeight === prev.timelineHeight) {
              return prev;
            }

            return {
              ...prev,
              timelineHeight: pendingHeight,
            };
          },
          commitToUndoStack: false,
        });
      };

      const onPointerMove = (moveEvent: PointerEvent) => {
        const deltaY = initialY - moveEvent.clientY;

        pendingHeight = clamp({
          value: initialHeight + deltaY,
          min: getMinTimelineHeight(),
          max: getMaxTimelineHeight(),
        });

        if (rafId === 0) {
          rafId = requestAnimationFrame(flush);
        }
      };

      const onPointerUp = () => {
        if (rafId !== 0) {
          cancelAnimationFrame(rafId);
          rafId = 0;
          flush();
        }
        const latestState = state.current;
        if (latestState) {
          saveTimelineHeight(latestState.timelineHeight);
        }
        window.removeEventListener("pointermove", onPointerMove);
        stopForcingSpecificCursor();
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp, { once: true });
    },
    [state, setState],
  );

  return (
    <div className="relative w-full">
      <div
        className="group absolute flex w-full flex-shrink-0 select-none items-center justify-center"
        style={style}
        onPointerDown={onPointerDown}
        title="Drag to resize the timeline"
      >
        <div className="h-[3px] w-12 rounded-full bg-black/15 group-hover:bg-editor-starter-accent" />
      </div>
    </div>
  );
};
