import type { VideoAsset } from "@/types/video";
import { assetKeyFor } from "@/components/nle-editor/remotion/asset-key";
import { speakerLabelsToSegments } from "./speaker-segments";
import { transcriptionItemsToCaptions } from "./transcription-items-to-captions";
import type {
  TranscriptItem,
  TranscriptionInfo,
  TranscriptionMap,
} from "./transcription-map-context";

export const buildTranscriptionMap = (
  assets: VideoAsset[] | undefined,
): TranscriptionMap => {
  const map: TranscriptionMap = new Map();

  for (const projectAsset of assets ?? []) {
    const photo = projectAsset.photos;
    if (!photo) {
      continue;
    }

    const rawItems = photo.transcription?.items;
    const transcriptItems =
      rawItems && Array.isArray(rawItems)
        ? (rawItems as TranscriptItem[])
        : undefined;
    const captions =
      transcriptItems != null
        ? transcriptionItemsToCaptions(transcriptItems)
        : [];

    const info: TranscriptionInfo = {
      assetId: photo.id,
      items: captions,
      // Diarization when the transcript carries it; absent otherwise, which the
      // Transcript tab reads as "one speaker" and renders without headers.
      speakerSegments: speakerLabelsToSegments(photo.transcription),
    };

    const key = assetKeyFor(photo.filename, photo.file_size_bytes);
    if (!map.has(key)) {
      map.set(key, info);
    }
  }

  return map;
};
