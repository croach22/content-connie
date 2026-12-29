// Feeds edit-by-text with local Whisper transcripts. The provider hands the editor a map
// keyed by filename + size; useARollTranscripts drives the Transcribe buttons. A new
// provider value after a transcript lands makes the Transcript tab fetch again.
import type { Caption } from "@remotion/captions";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EnsureTranscriptionsContext, type TranscriptionMap } from "@/components/nle-editor/editor/captioning/transcription-map-context";
import { assetKeyFor } from "@/components/nle-editor/remotion/asset-key";
import { getMainTrackIndex } from "@/components/nle-editor/editor/utils/magnetic-timeline";
import { useAllItems, useAssets, useTracks } from "@/components/nle-editor/editor/utils/use-context";

type Word = { text: string; startMs: number; endMs: number; speaker?: string };
export type TranscriptState = { status: "ready"; words: Word[]; source: string } | { status: "missing" | "queued" | "running" };

const getTranscript = async (p: string): Promise<TranscriptState> => (await fetch(`/api/transcript?path=${encodeURIComponent(p)}`)).json();

const toCaptions = (words: Word[]): Caption[] =>
  words.map((w, i) => ({ text: i === 0 ? w.text : ` ${w.text}`, startMs: w.startMs, endMs: w.endMs, timestampMs: w.startMs, confidence: null }));

// Files on V1 that carry speech: the ones edit-by-text reads.
const useARollFiles = () => {
  const { tracks } = useTracks();
  const { items } = useAllItems();
  const { assets } = useAssets();
  return useMemo(() => {
    const main = tracks[getMainTrackIndex(tracks)];
    const seen = new Map<string, { path: string; filename: string; size: number }>();
    for (const id of main?.items ?? []) {
      const item = items[id];
      if (item?.type !== "video") continue;
      const a = assets[item.assetId] as { path?: string; filename: string; size: number } | undefined;
      if (a?.path) seen.set(a.path, { path: a.path, filename: a.filename, size: a.size });
    }
    return [...seen.values()];
  }, [tracks, items, assets]);
};

const StatusContext = React.createContext<{ files: { path: string; filename: string; state?: TranscriptState }[]; transcribe: (p: string) => void }>({
  files: [],
  transcribe: () => {},
});
export const useARollTranscripts = () => React.useContext(StatusContext);

export const LocalTranscriptsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const files = useARollFiles();
  const [states, setStates] = useState<Record<string, TranscriptState>>({});
  const filesKey = files.map((f) => f.path).join("|");

  const refresh = useCallback(async () => {
    const next = Object.fromEntries(await Promise.all(files.map(async (f) => [f.path, await getTranscript(f.path)] as const)));
    setStates(next);
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filesKey]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Poll while Whisper runs, so the tab fills in when it finishes.
  const pending = Object.values(states).some((s) => s.status === "queued" || s.status === "running");
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
  }, [pending, refresh]);

  const transcribe = useCallback(
    (p: string) => {
      void fetch(`/api/transcript?path=${encodeURIComponent(p)}`, { method: "POST" }).then(() => refresh());
    },
    [refresh],
  );

  const readyKey = Object.entries(states).filter(([, s]) => s.status === "ready").map(([p]) => p).join("|");
  const latest = useRef(states);
  latest.current = states;
  const ensure = useMemo(
    () => async (): Promise<TranscriptionMap> => {
      const map: TranscriptionMap = new Map();
      for (const f of files) {
        const s = latest.current[f.path] ?? (await getTranscript(f.path));
        if (s.status === "ready") map.set(assetKeyFor(f.filename, f.size), { assetId: f.path, items: toCaptions(s.words) });
      }
      return map;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filesKey, readyKey],
  );

  const status = useMemo(() => ({ files: files.map((f) => ({ ...f, state: states[f.path] })), transcribe }), [files, states, transcribe]);
  return (
    <EnsureTranscriptionsContext.Provider value={ensure}>
      <StatusContext.Provider value={status}>{children}</StatusContext.Provider>
    </EnsureTranscriptionsContext.Provider>
  );
};
