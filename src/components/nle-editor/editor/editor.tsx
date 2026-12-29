"use client";

import type { PlayerRef } from "@remotion/player";
import { useRef } from "react";
import { Toaster } from "sonner";
import { ActionRow } from "./action-row/action-row";
import { UseLocalCachedAssets } from "./caching/use-local-cached-assets";
import { FEATURE_VOICEOVER } from "./flags";
import { ContextProvider } from "./context-provider";
import "./editor-starter.css";
import { FEATURE_RESIZE_TIMELINE_PANEL } from "./flags";
import { VoiceoverProvider } from "./voiceover/voiceover-provider";
import { ForceSpecificCursor } from "./force-specific-cursor";
import { PlaybackControls } from "./playback-controls";
import { PreviewSizeProvider } from "./preview-size-provider";
import { TimelineResizer } from "./timeline-resizer";
import { Timeline } from "./timeline/timeline";
import { TimelineContainer } from "./timeline/timeline-container";
import { TopPanel } from "./top-panel";
import { WaitForInitialized } from "./wait-for-initialized";
import { PlayerScrubProvider } from "./context/player-scrub-context";

const MaybeVoiceoverProvider: React.FC<{
  playerRef: React.RefObject<PlayerRef | null>;
  children: React.ReactNode;
}> = ({ playerRef, children }) => {
  if (!FEATURE_VOICEOVER) return <>{children}</>;
  return (
    <VoiceoverProvider playerRef={playerRef}>{children}</VoiceoverProvider>
  );
};

export const Editor: React.FC = () => {
  const playerRef = useRef<PlayerRef | null>(null);

  return (
    <div className="bg-editor-starter-bg flex h-screen w-screen flex-col items-center justify-between">
      <ContextProvider>
        <WaitForInitialized>
          <PlayerScrubProvider playerRef={playerRef}>
            <MaybeVoiceoverProvider playerRef={playerRef}>
              <PreviewSizeProvider>
                <ActionRow playerRef={playerRef} />
                <TopPanel playerRef={playerRef} />
              </PreviewSizeProvider>
              <PlaybackControls playerRef={playerRef} />
              {FEATURE_RESIZE_TIMELINE_PANEL && <TimelineResizer />}
              <TimelineContainer playerRef={playerRef}>
                <Timeline playerRef={playerRef} />
              </TimelineContainer>
            </MaybeVoiceoverProvider>
          </PlayerScrubProvider>
        </WaitForInitialized>
        <ForceSpecificCursor />
        <UseLocalCachedAssets />
        <Toaster theme="dark" />
      </ContextProvider>
    </div>
  );
};
