import exportService from "@/services/export.service";
import { getEditorExportFileName } from "../../remotion/constants";
import { taskIndicatorRef } from "../action-row/tasks-indicator/tasks-indicator";
import { SetState } from "../context-provider";
import {
  addRenderingTask,
  updateRenderingTask,
} from "../state/actions/set-render-state";
import { generateRandomId } from "../utils/generate-random-id";
import { CodecOption } from "./codec-selector";

const POLL_INTERVAL_MS = 2000;

export type RenderingTaskState =
  | {
      type: "render-initiated";
    }
  | {
      type: "done";
      outputFile: string;
      // The backend export API doesn't report file size.
      outputSizeInBytes: number | null;
      doneAt: number;
    }
  | {
      type: "in-progress";
      overallProgress: number;
    }
  | {
      type: "error";
      error: string;
    };

export type RenderingTask = {
  id: string;
  outputName: string;
  status: RenderingTaskState;
  codec: CodecOption;
  durationInSeconds: number;
  startedAt: number;
  type: "rendering";
};

const setTaskStatus = (
  setState: SetState,
  taskId: string,
  newStatus: RenderingTaskState,
) => {
  setState({
    commitToUndoStack: false,
    update: (prevState) =>
      updateRenderingTask({ state: prevState, taskId, newStatus }),
  });
};

// Renders the video's saved timeline on the backend export pipeline and tracks
// it as an editor task. Callers must persist any pending editor changes first —
// the backend renders remotion_metadata as stored, not the live editor state.
export const triggerBackendRender = async ({
  projectId,
  projectName,
  compositionDurationInSeconds,
  setState,
  exportId: running,
}: {
  projectId: number;
  projectName?: string;
  compositionDurationInSeconds: number;
  setState: SetState;
  /** Follow an export already running instead of starting one. */
  exportId?: string;
}) => {
  const taskId = generateRandomId();

  setState({
    commitToUndoStack: false,
    update: (prevState) => {
      return addRenderingTask({
        state: prevState,
        task: {
          id: taskId,
          status: { type: "render-initiated" },
          codec: "h264",
          outputName: getEditorExportFileName("h264", projectName),
          durationInSeconds: compositionDurationInSeconds,
          startedAt: Date.now(),
          type: "rendering",
        },
      });
    },
  });
  if (!running) taskIndicatorRef.current?.open();

  try {
    const exportId =
      running ??
      (await exportService.startExport({
        projectId,
        format: "mp4",
      }));

    for (;;) {
      const { status, progress, downloadUrl, error } =
        await exportService.getExportStatus(exportId);

      if (status === "completed") {
        if (!downloadUrl) {
          throw new Error("Export completed but returned no download URL");
        }
        setTaskStatus(setState, taskId, {
          type: "done",
          outputFile: downloadUrl,
          outputSizeInBytes: null,
          doneAt: Date.now(),
        });
        return;
      }

      if (status === "failed" || status === "not_found") {
        throw new Error(error || "Render failed");
      }

      setTaskStatus(setState, taskId, {
        type: "in-progress",
        overallProgress: (progress ?? 0) / 100,
      });

      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  } catch (e) {
    setTaskStatus(setState, taskId, {
      type: "error",
      error: e instanceof Error ? e.message : "Unknown error",
    });
  }
};
