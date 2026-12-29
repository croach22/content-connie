import { PlayerRef } from "@remotion/player";
import React from "react";
import {
  FEATURE_DOWNLOAD_STATE,
  FEATURE_LOAD_STATE,
  FEATURE_REDO_BUTTON,
  FEATURE_UNDO_BUTTON,
} from "../flags";
import { DownloadStateButton } from "./download-state-button";
import { LoadStateButton } from "./load-state-button";
import { RedoButton } from "./redo-button";
import { TasksIndicator } from "./tasks-indicator/tasks-indicator";
import { UndoButton } from "./undo-button";

export const ActionRow: React.FC<{
  playerRef: React.RefObject<PlayerRef | null>;
}> = ({}) => {
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center gap-0.5">
        {FEATURE_UNDO_BUTTON && <UndoButton />}
        {FEATURE_REDO_BUTTON && <RedoButton />}
        {FEATURE_DOWNLOAD_STATE && <DownloadStateButton />}
        {FEATURE_LOAD_STATE && <LoadStateButton />}
      </div>
      <TasksIndicator />
    </div>
  );
};
