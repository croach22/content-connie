import type { Transcript } from "@/types/transcript";
import type { SpeakerSegment } from "./transcription-map-context";

const toMs = (value: string | undefined): number | null => {
  if (!value) return null;
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 1000) : null;
};

/**
 * Convert an AWS-Transcribe-style `speaker_labels.segments` list into
 * source-media-ms speaker spans. Returns [] when the transcript wasn't diarized
 * (single speaker / diarization off), which the transcript UI treats as "no
 * speaker headers".
 */
export const speakerLabelsToSegments = (
  transcript: Transcript | null | undefined,
): SpeakerSegment[] => {
  const segments = transcript?.speaker_labels?.segments;
  if (!Array.isArray(segments)) return [];

  const result: SpeakerSegment[] = [];
  for (const seg of segments) {
    const startMs = toMs(seg.start_time);
    const endMs = toMs(seg.end_time);
    if (startMs == null || endMs == null || !seg.speaker_label) continue;
    result.push({ startMs, endMs, speaker: seg.speaker_label });
  }
  return result;
};
