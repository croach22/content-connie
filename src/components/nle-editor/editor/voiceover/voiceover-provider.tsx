import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { PlayerRef } from "@remotion/player";
import { useVoiceoverRecording } from "./use-voiceover-recording";
import { VoiceoverOverlay } from "./voiceover-overlay";
import {
  useAllItems,
  useAssets,
  useFps,
  useTracks,
  useWriteContext,
} from "../utils/use-context";
import {
  commitVoiceoverToEditorState,
  type VoiceoverUploadContext,
} from "./commit-voiceover";
import { ensureCanonicalTrackLayout } from "../tracks/track-kinds";
import { getVoiceoverTracks, isVoiceoverTrack } from "./voiceover-track-utils";
import { deleteItems } from "../state/actions/delete-items";
import {
  cacheVoiceoverWaveform,
  deleteVoiceoverWaveform,
  getVoiceoverWaveform,
} from "../caching/indexeddb";
import { pollVoiceoverStatus } from "./poll-voiceover-status";
import type { AudioAsset } from "../assets/assets";
import { transcriptionItemsToCaptions } from "../captioning/transcription-items-to-captions";

interface PendingRecording {
  blob: Blob;
  audioUrl: string;
  startFrame: number;
  durationSeconds: number;
  waveform?: number[];
}

export type VoiceoverProcessingStatus = "uploading" | "processing" | "ready";

interface VoiceoverContextType {
  isRecording: boolean;
  recordStartFrame: number | null;
  recDuration: number;
  onClickAdd: () => void;
  onDeleteClip: (id: string) => void;
  waveformCache: Map<string, number[]>;
  processingStatus: Map<string, VoiceoverProcessingStatus>;
}

const VoiceoverContext = createContext<VoiceoverContextType | null>(null);

export const useVoiceoverContext = () => {
  return useContext(VoiceoverContext);
};

export const VoiceoverProvider: React.FC<{
  playerRef: React.RefObject<PlayerRef | null>;
  children: React.ReactNode;
  uploadContext?: VoiceoverUploadContext;
}> = ({ playerRef, children, uploadContext }) => {
  const { fps } = useFps();
  const { setState } = useWriteContext();
  const { tracks } = useTracks();
  const { items } = useAllItems();
  const { assets } = useAssets();

  const [pendingRecording, setPendingRecording] =
    useState<PendingRecording | null>(null);
  const waveformCacheRef = useRef(new Map<string, number[]>());
  const [waveformVersion, setWaveformVersion] = useState(0);

  // Per-item processing status. Updates trigger re-render via
  // `processingVersion`.
  const processingStatusRef = useRef(
    new Map<string, VoiceoverProcessingStatus>(),
  );
  const [processingVersion, setProcessingVersion] = useState(0);
  const bumpProcessingVersion = useCallback(
    () => setProcessingVersion((v) => v + 1),
    [],
  );

  // Active poll cancellers, keyed by itemId, so we can stop them
  // on unmount or when a clip is deleted.
  const pollersRef = useRef(new Map<string, () => void>());

  const recording = useVoiceoverRecording(playerRef);

  // Rehydrate waveforms from IndexedDB for existing voiceover items.
  // This covers the case where the user reloads before the server
  // waveform_index has arrived.
  useEffect(() => {
    let cancelled = false;
    const voTracks = tracks.filter((t) => isVoiceoverTrack(t));
    const voItemIds = voTracks.flatMap((t) => t.items);
    const missing = voItemIds.filter((id) => !waveformCacheRef.current.has(id));
    if (missing.length === 0) return;

    (async () => {
      let didLoad = false;
      for (const id of missing) {
        try {
          const wf = await getVoiceoverWaveform(id);
          if (cancelled) return;
          if (wf) {
            waveformCacheRef.current.set(id, wf);
            didLoad = true;
          }
        } catch {
          // ignore
        }
      }
      if (didLoad && !cancelled) {
        setWaveformVersion((v) => v + 1);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tracks]);

  // Ensure the canonical track layout exists (A-Roll + voiceover/sounds/music).
  // Re-runs whenever the tracks list changes. We do a cheap pre-check to
  // avoid dispatching a setState on every render when the layout is already
  // canonical — the main migration runs once at hydration, this is a safety
  // net for paths that bypass it.
  useEffect(() => {
    const hasARoll = tracks.some((t) => t.kind === "a-roll");
    const hasVoiceover = tracks.some((t) => t.kind === "voiceover");
    const hasSounds = tracks.some((t) => t.kind === "sounds");
    const hasMusic = tracks.some((t) => t.kind === "music");
    if (hasARoll && hasVoiceover && hasSounds && hasMusic) {
      return;
    }

    setState({
      update: (state) => {
        const newTracks = ensureCanonicalTrackLayout(
          state.undoableState.tracks,
        );
        if (
          newTracks.length === state.undoableState.tracks.length &&
          newTracks.every((t, i) => t === state.undoableState.tracks[i])
        ) {
          return state;
        }
        return {
          ...state,
          undoableState: { ...state.undoableState, tracks: newTracks },
        };
      },
      commitToUndoStack: false,
    });
  }, [tracks, setState]);

  const getCurrentFrame = useCallback((): number => {
    return playerRef.current?.getCurrentFrame() ?? 0;
  }, [playerRef]);

  const voiceoverItemCount = useMemo(() => {
    const voTracks = getVoiceoverTracks(tracks);
    return voTracks.reduce((sum, t) => sum + t.items.length, 0);
  }, [tracks]);

  const startPolling = useCallback(
    ({
      itemId,
      assetId,
      filename,
      fileSize,
    }: {
      itemId: string;
      assetId: string;
      filename: string;
      fileSize: number;
    }) => {
      if (!uploadContext) return;
      if (pollersRef.current.has(itemId)) return;

      processingStatusRef.current.set(itemId, "processing");
      bumpProcessingVersion();

      const cancel = pollVoiceoverStatus({
        itemId,
        filename,
        fileSize,
        albumId: uploadContext.albumId,
        onWaveformReady: ({ waveformIndex, remoteUrl, photoId }) => {
          setState({
            update: (state) => {
              const existing = state.undoableState.assets[assetId];
              if (!existing || existing.type !== "audio") return state;
              const updated: AudioAsset = {
                ...existing,
                waveformIndex,
                remoteUrl: remoteUrl ?? existing.remoteUrl,
                remoteFileKey: existing.remoteFileKey ?? `photo:${photoId}`,
              };
              return {
                ...state,
                undoableState: {
                  ...state.undoableState,
                  assets: {
                    ...state.undoableState.assets,
                    [assetId]: updated,
                  },
                },
                assetStatus: {
                  ...state.assetStatus,
                  [assetId]: { type: "uploaded" },
                },
              };
            },
            commitToUndoStack: false,
          });
          // Server is now the source of truth; drop the local cache.
          void deleteVoiceoverWaveform(itemId);
        },
        onTranscriptReady: (transcript) => {
          const captionItems = transcriptionItemsToCaptions(transcript.items);
          setState({
            update: (state) => {
              const existing = state.undoableState.assets[assetId];
              if (!existing || existing.type !== "audio") return state;
              const updated: AudioAsset = {
                ...existing,
                transcribedCaptions: captionItems,
              };
              return {
                ...state,
                undoableState: {
                  ...state.undoableState,
                  assets: {
                    ...state.undoableState.assets,
                    [assetId]: updated,
                  },
                },
              };
            },
            commitToUndoStack: false,
          });
          processingStatusRef.current.set(itemId, "ready");
          bumpProcessingVersion();
          pollersRef.current.delete(itemId);
        },
        onTimeout: () => {
          // Leave status as "processing" so the UI can show a stale state
          // without crashing. Polling stops; user can re-record if needed.
          pollersRef.current.delete(itemId);
        },
      });

      pollersRef.current.set(itemId, cancel);
    },
    [bumpProcessingVersion, setState, uploadContext],
  );

  // On mount / when items change: for any voiceover item that doesn't yet
  // have a server-generated waveform_index, kick off polling. This covers
  // both freshly committed voiceovers and ones that were mid-processing
  // when the page was reloaded.
  useEffect(() => {
    if (!uploadContext) return;
    const voTracks = tracks.filter((t) => isVoiceoverTrack(t));
    for (const track of voTracks) {
      for (const id of track.items) {
        const item = items[id];
        if (!item || item.type !== "audio") continue;
        const asset = assets[item.assetId];
        if (!asset || asset.type !== "audio") continue;
        if (asset.waveformIndex) continue;
        if (pollersRef.current.has(id)) continue;

        startPolling({
          itemId: id,
          assetId: asset.id,
          filename: asset.filename,
          fileSize: asset.size,
        });
      }
    }
  }, [tracks, items, assets, uploadContext, startPolling]);

  // Cancel all pollers on unmount
  useEffect(() => {
    const pollers = pollersRef.current;
    return () => {
      for (const cancel of pollers.values()) {
        cancel();
      }
      pollers.clear();
    };
  }, []);

  const handleClickAdd = useCallback(() => {
    recording.openOverlay(getCurrentFrame());
  }, [recording, getCurrentFrame]);

  const handleStartRecording = useCallback(() => {
    recording.startRecording();
  }, [recording]);

  const extractWaveform = useCallback(
    async (audioUrl: string): Promise<number[] | undefined> => {
      try {
        const response = await fetch(audioUrl);
        const arrayBuffer = await response.arrayBuffer();
        const audioCtx = new AudioContext();
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        const channelData = audioBuffer.getChannelData(0);
        const numBars = 40;
        const blockSize = Math.floor(channelData.length / numBars);
        const waveform: number[] = [];
        for (let i = 0; i < numBars; i++) {
          let sum = 0;
          for (let j = 0; j < blockSize; j++) {
            sum += Math.abs(channelData[i * blockSize + j]);
          }
          waveform.push(sum / blockSize);
        }
        const max = Math.max(...waveform, 0.01);
        audioCtx.close();
        return waveform.map((v) => v / max);
      } catch {
        return undefined;
      }
    },
    [],
  );

  const handleStopRecording = useCallback(async () => {
    const result = await recording.stopRecording();

    if (result.audioBlob && result.audioUrl) {
      const waveform = await extractWaveform(result.audioUrl);
      setPendingRecording({
        blob: result.audioBlob,
        audioUrl: result.audioUrl,
        startFrame: result.startFrame,
        durationSeconds: result.durationSeconds,
        waveform,
      });
    }
  }, [recording, extractWaveform]);

  const handleKeepTake = useCallback(async () => {
    if (!pendingRecording) {
      recording.keepTake();
      return;
    }

    const label = `VO ${voiceoverItemCount + 1}`;
    const durationInFrames = Math.max(
      1,
      Math.round(pendingRecording.durationSeconds * fps),
    );

    const { itemId, endFrame } = await commitVoiceoverToEditorState({
      audioBlob: pendingRecording.blob,
      startFrame: pendingRecording.startFrame,
      durationInFrames,
      fps,
      setState,
      clipLabel: label,
      uploadContext,
    });

    if (pendingRecording.waveform) {
      waveformCacheRef.current.set(itemId, pendingRecording.waveform);
      setWaveformVersion((v) => v + 1);
      // Persist locally so it survives reloads until the server
      // waveform_index arrives via polling.
      void cacheVoiceoverWaveform({
        itemId,
        waveform: pendingRecording.waveform,
      });
    }

    URL.revokeObjectURL(pendingRecording.audioUrl);
    setPendingRecording(null);
    playerRef.current?.seekTo(endFrame);
    recording.keepTake();
  }, [
    pendingRecording,
    voiceoverItemCount,
    fps,
    setState,
    playerRef,
    recording,
    uploadContext,
  ]);

  const handleRestartTake = useCallback(() => {
    if (pendingRecording) {
      URL.revokeObjectURL(pendingRecording.audioUrl);
      setPendingRecording(null);
    }
    recording.restartTake();
  }, [pendingRecording, recording]);

  const handleDeleteClip = useCallback(
    (itemId: string) => {
      waveformCacheRef.current.delete(itemId);
      void deleteVoiceoverWaveform(itemId);
      const cancel = pollersRef.current.get(itemId);
      if (cancel) {
        cancel();
        pollersRef.current.delete(itemId);
      }
      processingStatusRef.current.delete(itemId);
      bumpProcessingVersion();
      setState({
        update: (state) => deleteItems(state, [itemId]),
        commitToUndoStack: true,
      });
    },
    [bumpProcessingVersion, setState],
  );

  const handleClose = useCallback(() => {
    if (pendingRecording) {
      URL.revokeObjectURL(pendingRecording.audioUrl);
      setPendingRecording(null);
    }
    recording.closeOverlay();
  }, [pendingRecording, recording]);

  const contextValue = useMemo<VoiceoverContextType>(
    () => ({
      isRecording: recording.voState === "recording",
      recordStartFrame: recording.recordStartFrame,
      recDuration: recording.recDuration,
      onClickAdd: handleClickAdd,
      onDeleteClip: handleDeleteClip,
      waveformCache: waveformCacheRef.current,
      processingStatus: processingStatusRef.current,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      recording.voState,
      recording.recordStartFrame,
      recording.recDuration,
      handleClickAdd,
      handleDeleteClip,
      waveformVersion,
      processingVersion,
    ],
  );

  return (
    <VoiceoverContext.Provider value={contextValue}>
      {children}
      <VoiceoverOverlay
        voState={recording.voState}
        selectedMic={recording.selectedMic}
        mics={recording.mics}
        recDuration={recording.recDuration}
        countdownValue={recording.countdownValue}
        analyserRef={recording.analyserRef}
        pendingAudioUrl={pendingRecording?.audioUrl}
        pendingDuration={pendingRecording?.durationSeconds ?? 0}
        pendingWaveform={pendingRecording?.waveform}
        onSelectMic={recording.selectMic}
        onStartRecording={handleStartRecording}
        onStopRecording={handleStopRecording}
        onKeepTake={handleKeepTake}
        onRestartTake={handleRestartTake}
        onClose={handleClose}
      />
    </VoiceoverContext.Provider>
  );
};
