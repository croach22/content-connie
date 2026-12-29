import { AudioItem } from "../../../items/audio/audio-item-type";
import { GifItem } from "../../../items/gif/gif-item-type";
import { ImageItem } from "../../../items/image/image-item-type";
import { VideoItem } from "../../../items/video/video-item-type";
import { useAssetFromItem, useAssetStatus } from "../../../utils/use-context";
import { UploadInfo } from "./upload-info";

/**
 * Source status, shown only while the file is still arriving.
 *
 * It used to be a permanent block of filename, source duration and size. The
 * header names the file now, the SOURCE duration reads as the clip's length on
 * a short cut (42:46 above a 20s clip), and the size is trivia. Upload progress
 * is the one part worth space, and only until the upload finishes.
 */
export const SourceControls: React.FC<{
  item: VideoItem | ImageItem | GifItem | AudioItem;
}> = ({ item }) => {
  const asset = useAssetFromItem(item);
  const { assetStatus } = useAssetStatus();
  const currentAssetStatus = assetStatus[asset.id];

  if (currentAssetStatus?.type !== "in-progress") return null;

  return (
    <div className="flex h-8 items-center gap-1.5 border-b border-black/[0.06] px-3 text-[11px] text-ink-2">
      <UploadInfo asset={asset} status={currentAssetStatus} />
    </div>
  );
};
