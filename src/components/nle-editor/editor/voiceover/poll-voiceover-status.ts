import foldersService from "@/services/folders.service";
import { assetKeyFor } from "@/components/nle-editor/remotion/asset-key";
import type { Asset, WaveformIndex } from "@/types/asset";
import type { Transcript } from "@/types/transcript";

const POLL_INTERVAL_MS = 5_000;
const POLL_TIMEOUT_MS = 3 * 60 * 1000;

export type PollVoiceoverStatusOptions = {
  itemId: string;
  filename: string;
  fileSize: number;
  albumId: number;
  onWaveformReady: (data: {
    waveformIndex: WaveformIndex;
    remoteUrl: string | null;
    photoId: number;
  }) => void;
  onTranscriptReady: (transcript: Transcript) => void;
  onTimeout?: () => void;
};

/**
 * Polls the album details endpoint until the backend has finished
 * generating both the waveform_index and transcription for a freshly
 * uploaded voiceover.
 *
 * Returns a `cancel` function that stops the loop.
 */
export const pollVoiceoverStatus = ({
  filename,
  fileSize,
  albumId,
  onWaveformReady,
  onTranscriptReady,
  onTimeout,
}: PollVoiceoverStatusOptions): (() => void) => {
  const targetKey = assetKeyFor(filename, fileSize);
  const deadline = Date.now() + POLL_TIMEOUT_MS;

  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let waveformDelivered = false;
  let transcriptDelivered = false;

  const tick = async () => {
    if (cancelled) return;

    try {
      const album = await foldersService.getFolderById(albumId);
      if (cancelled) return;

      const photos: Asset[] = album?.photos ?? [];
      const match = photos.find(
        (p) => assetKeyFor(p.filename, p.file_size_bytes) === targetKey,
      );

      if (match) {
        if (!waveformDelivered && match.variants?.waveform_index) {
          waveformDelivered = true;
          const remoteUrl = match.variants?.audio?.audio_url ?? null;
          onWaveformReady({
            waveformIndex: match.variants.waveform_index,
            remoteUrl,
            photoId: match.id,
          });
        }

        if (!transcriptDelivered && match.transcription) {
          transcriptDelivered = true;
          onTranscriptReady(match.transcription);
        }
      }
    } catch {
      // Swallow errors and retry on next tick
    }

    if (waveformDelivered && transcriptDelivered) {
      return;
    }

    if (Date.now() >= deadline) {
      onTimeout?.();
      return;
    }

    if (!cancelled) {
      timer = setTimeout(tick, POLL_INTERVAL_MS);
    }
  };

  // Kick off the first poll on the next tick to give the upload
  // a moment to register on the backend.
  timer = setTimeout(tick, POLL_INTERVAL_MS);

  return () => {
    cancelled = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
};
