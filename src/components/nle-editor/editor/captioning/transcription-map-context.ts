import { createContext, useContext } from "react";
import type { Transcript } from "@/types/transcript";
import { Caption } from "@remotion/captions";

export type TranscriptItem = Transcript["items"][number];
export type TranscriptSegment = Transcript["audio_segments"][number];

/** A contiguous span (source-media ms) attributed to one speaker. */
export type SpeakerSegment = {
  startMs: number;
  endMs: number;
  speaker: string;
};

export type TranscriptionInfo = {
  assetId: number | string;
  items: Caption[];
  /** Optional speaker diarization; absent when the transcript wasn't diarized. */
  speakerSegments?: SpeakerSegment[];
};
export type TranscriptionMap = Map<string, TranscriptionInfo>;

const defaultMap: TranscriptionMap = new Map();

// Transcripts are kept off the initial editor payload — they scale with source
// length and only captioning reads them — so they're fetched on demand rather
// than published through a context value.
export type EnsureTranscriptions = () => Promise<TranscriptionMap>;

export const EnsureTranscriptionsContext = createContext<EnsureTranscriptions>(
  async () => defaultMap,
);

export const useEnsureTranscriptions = (): EnsureTranscriptions => {
  return useContext(EnsureTranscriptionsContext);
};
