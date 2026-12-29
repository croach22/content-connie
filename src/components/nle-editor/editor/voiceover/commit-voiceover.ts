import Uploader from "@/lib/uploader";
import { buildContentUploadKey } from "@/lib/s3Utils";
import { SetState } from "../context-provider";
import { AudioAsset } from "../assets/assets";
import { AudioItem } from "../items/audio/audio-item-type";
import { addAssetToState } from "../state/actions/add-asset-to-state";
import { EditorState } from "../state/types";
import { cacheAssetLocally } from "../caching/indexeddb";
import { setLocalUrl } from "../caching/load-to-blob-url";
import { generateRandomId } from "../utils/generate-random-id";
import { findAvailableAudioTrack } from "../tracks/track-kinds";
import { fixWebmDuration } from "./fix-webm-duration";

export interface VoiceoverUploadContext {
  organizationId: string;
  albumId: number;
  projectId?: number;
}

export type VoiceoverUploadHandle = {
  filename: string;
  fileSize: number;
  promise: Promise<void>;
};

export async function commitVoiceoverToEditorState({
  audioBlob,
  startFrame,
  durationInFrames,
  fps,
  setState,
  clipLabel,
  uploadContext,
}: {
  audioBlob: Blob;
  startFrame: number;
  durationInFrames: number;
  fps: number;
  setState: SetState;
  clipLabel: string;
  uploadContext?: VoiceoverUploadContext;
}): Promise<{
  itemId: string;
  assetId: string;
  endFrame: number;
  upload: VoiceoverUploadHandle | null;
}> {
  const assetId = generateRandomId();
  const itemId = generateRandomId();
  const filename = `${clipLabel.replace(/\s+/g, "-").toLowerCase()}-${Date.now()}.webm`;

  const durationInSeconds = durationInFrames / fps;

  // MediaRecorder webm output omits the EBML SegmentInfo Duration (Chrome
  // bug 642012). Patch it in before we persist or upload anywhere — that
  // way the local cache, the IndexedDB blob, and the file uploaded to S3
  // are all valid containers that ffprobe can read normally.
  const fixedBlob = await fixWebmDuration(
    audioBlob,
    Math.max(1, Math.round(durationInSeconds * 1000)),
  );

  const asset: AudioAsset = {
    id: assetId,
    type: "audio",
    durationInSeconds,
    filename,
    remoteUrl: null,
    remoteFileKey: null,
    size: fixedBlob.size,
    mimeType: fixedBlob.type,
  };

  const item: AudioItem = {
    id: itemId,
    type: "audio",
    from: startFrame,
    durationInFrames,
    audioStartFromInSeconds: 0,
    decibelAdjustment: 0,
    playbackRate: 1,
    audioFadeInDurationInSeconds: 0,
    audioFadeOutDurationInSeconds: 0,
    assetId,
    top: 0,
    left: 0,
    width: 100,
    height: 100,
    opacity: 1,
    isDraggingInTimeline: false,
  };

  // Cache blob locally for immediate playback
  await cacheAssetLocally({ assetId, value: fixedBlob });
  const blobUrl = URL.createObjectURL(fixedBlob);
  setLocalUrl(assetId, blobUrl);

  // Add item + asset to editor state on a voiceover track.
  // We immediately mark the asset as "uploaded" (rather than the default
  // "pending-upload" set by addAssetToState) so AutoSave isn't blocked
  // while the background upload is in flight. The local IndexedDB blob
  // is the playback source until polling delivers the server URL +
  // waveform_index, so persisting state with no remoteUrl is fine —
  // hydration will fill it in once the backend has the file.
  setState({
    update: (state: EditorState) => {
      const { tracks: updatedTracks, trackIndex } = findAvailableAudioTrack(
        state.undoableState.tracks,
        state.undoableState.items,
        "voiceover",
        item.from,
        item.durationInFrames,
      );

      const finalTracks = updatedTracks.map((track, idx) => {
        if (idx === trackIndex) {
          return { ...track, items: [...track.items, item.id] };
        }
        return track;
      });

      const withItem: EditorState = {
        ...state,
        undoableState: {
          ...state.undoableState,
          tracks: finalTracks,
          items: { ...state.undoableState.items, [item.id]: item },
        },
        selectedItems: [item.id],
      };

      const withAsset = addAssetToState({ state: withItem, asset });
      return {
        ...withAsset,
        assetStatus: {
          ...withAsset.assetStatus,
          [asset.id]: { type: "uploaded" },
        },
      };
    },
    commitToUndoStack: true,
  });

  // Upload to S3 via the standard pipeline (same path as media tab FileUploader)
  let upload: VoiceoverUploadHandle | null = null;
  if (uploadContext) {
    const audioFile = new File([fixedBlob], filename, { type: fixedBlob.type });
    const uploader = new Uploader({ file: audioFile });

    const promise = new Promise<void>((resolve, reject) => {
      uploader.onFinished(() => resolve());
      uploader.onError((error) => {
        // Log so the user has a breadcrumb. The asset is already marked
        // "uploaded" locally so the recording isn't lost — but the server
        // never received the file and polling will time out.
        // eslint-disable-next-line no-console
        console.error("Voiceover upload failed", error);
        reject(error);
      });
    });

    const key = buildContentUploadKey(audioFile, uploadContext.organizationId);
    void uploader.start(key, uploadContext.albumId, uploadContext.projectId);

    upload = {
      filename,
      fileSize: fixedBlob.size,
      promise,
    };
  }

  const endFrame = item.from + item.durationInFrames;
  return { itemId: item.id, assetId: asset.id, endFrame, upload };
}
