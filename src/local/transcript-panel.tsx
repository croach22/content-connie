// Transcript tab: edit-by-text over the A-roll, with a strip on top that shows which V1
// files have a transcript and transcribes the rest with local Whisper.
import type { PlayerRef } from "@remotion/player";
import { AudioLines, FileText, Loader2 } from "lucide-react";
import React from "react";
import TranscriptTab from "./transcript-tab";
import { useARollTranscripts } from "./transcripts";

export const TranscriptPanel: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  const { files, transcribe } = useARollTranscripts();
  const missing = files.filter((f) => f.state && f.state.status !== "ready");

  return (
    <div className="flex h-full min-h-0 flex-col">
      {missing.length > 0 && (
        <div className="shrink-0 border-b border-app-hairline">
          <div className="le-pane-header border-b-0 text-ink-2">
            <AudioLines className="size-3.5" />
            Needs a transcript
          </div>
          <div className="space-y-1 px-3 pb-3">
            {missing.map((f) => (
              <div key={f.path} className="flex h-7 items-center gap-2 text-[12px]">
                <span className="min-w-0 flex-1 truncate text-ink-2" title={f.path}>{f.filename}</span>
                {f.state?.status === "missing" ? (
                  <button onClick={() => transcribe(f.path)} className="le-btn h-6">
                    Transcribe
                  </button>
                ) : (
                  <span className="flex items-center gap-1.5 text-[11px] text-ink-3">
                    <Loader2 className="size-3 animate-spin" />
                    {f.state?.status === "running" ? "Transcribing…" : "Queued"}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {files.length === 0 ? (
        <>
          <header className="le-pane-header">Transcript</header>
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <FileText className="size-5 text-ink-3" />
            <p className="text-[12px] text-ink-2">No speech to edit yet</p>
            <p className="text-[11px] text-ink-3">Put a video with speech on V1 to edit it by text.</p>
          </div>
        </>
      ) : (
        <TranscriptTab playerRef={playerRef} />
      )}
    </div>
  );
};
