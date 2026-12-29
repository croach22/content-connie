import { useMemo, useCallback } from "react";
import { useVoiceoverContext } from "./voiceover-provider";
import { VoiceoverTrack, VoiceoverClip } from "./voiceover-track";
import {
  useAllItems,
  useAssets,
  useTracks,
  useWriteContext,
} from "../utils/use-context";
import { getVoiceoverTracks } from "./voiceover-track-utils";
import { AudioItem } from "../items/audio/audio-item-type";

export const VoiceoverTimelineRow: React.FC<{
  durationInFrames: number;
  timelineWidth: number;
  sideOnly?: boolean;
  contentOnly?: boolean;
}> = ({ durationInFrames, timelineWidth, sideOnly, contentOnly }) => {
  const ctx = useVoiceoverContext();
  const { tracks } = useTracks();
  const { items } = useAllItems();
  const { assets } = useAssets();
  const { setState } = useWriteContext();

  const voiceoverTracks = useMemo(() => getVoiceoverTracks(tracks), [tracks]);

  const clips: VoiceoverClip[] = useMemo(() => {
    const result: VoiceoverClip[] = [];
    for (const track of voiceoverTracks) {
      for (const id of track.items) {
        const item = items[id];
        if (!item || item.type !== "audio") continue;
        const audioItem = item as AudioItem;
        const asset = assets[audioItem.assetId];
        const waveform = ctx?.waveformCache.get(id);
        result.push({
          id: audioItem.id,
          from: audioItem.from,
          durationFrames: audioItem.durationInFrames,
          label: asset?.filename?.replace(/\.\w+$/, "") ?? "VO",
          waveform,
        });
      }
    }
    return result;
  }, [voiceoverTracks, items, assets, ctx?.waveformCache]);

  const isMuted = useMemo(
    () => voiceoverTracks.length > 0 && voiceoverTracks[0].muted,
    [voiceoverTracks],
  );

  const handleToggleMute = useCallback(() => {
    setState({
      update: (state) => {
        const newTracks = state.undoableState.tracks.map((track) => {
          const isVo = track.id.startsWith("voiceover-track");
          if (!isVo) return track;
          return { ...track, muted: !isMuted };
        });
        return {
          ...state,
          undoableState: { ...state.undoableState, tracks: newTracks },
        };
      },
      commitToUndoStack: true,
    });
  }, [setState, isMuted]);

  const handleSelectClip = useCallback(
    (clipId: string) => {
      setState({
        update: (state) => ({
          ...state,
          selectedItems: clipId ? [clipId] : [],
        }),
        commitToUndoStack: false,
      });
    },
    [setState],
  );

  if (!ctx) return null;

  return (
    <VoiceoverTrack
      clips={clips}
      totalFrames={durationInFrames}
      onClickAdd={ctx.onClickAdd}
      onDeleteClip={ctx.onDeleteClip}
      onSelectClip={handleSelectClip}
      isRecording={ctx.isRecording}
      liveRecordingFrom={null}
      recDurationFrames={0}
      timelineWidth={timelineWidth}
      sideOnly={sideOnly}
      contentOnly={contentOnly}
      muted={isMuted}
      onToggleMute={handleToggleMute}
    />
  );
};
