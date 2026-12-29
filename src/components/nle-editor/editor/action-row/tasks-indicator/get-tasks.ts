import { AssetUploadTask } from "../../assets/assets";
import { CaptioningTask } from "../../captioning/caption-state";
import { RenderingTask } from "../../rendering/render-state";
import { truthy } from "../../utils/truthy";

export type Task = CaptioningTask | RenderingTask | AssetUploadTask;

export const getTasks = ({
  renderState,
  captioning,
  assetUploads,
}: {
  renderState: RenderingTask[];
  captioning: CaptioningTask[];
  assetUploads: AssetUploadTask[];
}): Task[] => {
  const renderingAndCaptioning: (RenderingTask | CaptioningTask)[] = [
    ...renderState,
    ...captioning,
  ];
  const newestFirst = renderingAndCaptioning.sort(
    (a, b) => b.startedAt - a.startedAt,
  );

  return [...assetUploads, ...newestFirst].filter(truthy);
};
