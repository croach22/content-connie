import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Square,
  X,
} from "lucide-react";
import { Z_INDEX_VOICEOVER_OVERLAY } from "../z-indices";
import { VoiceoverCountdown } from "./voiceover-countdown";
import type { VoiceoverState, MicDevice } from "./use-voiceover-recording";

const LiveVisualizer: React.FC<{
  isActive: boolean;
  analyserRef: React.RefObject<AnalyserNode | null>;
}> = ({ isActive, analyserRef }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<number>(0);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;

    const w = c.width;
    const h = c.height;
    const n = 30;
    const barW = w / n - 1;

    const draw = () => {
      ctx.clearRect(0, 0, w, h);

      const analyser = analyserRef.current;
      if (isActive && analyser) {
        // Use time-domain data for even waveform across all bars
        const bufLen = analyser.fftSize;
        const dataArray = new Uint8Array(bufLen);
        analyser.getByteTimeDomainData(dataArray);

        // Compute RMS amplitude per bar segment
        const samplesPerBar = Math.floor(bufLen / n);
        for (let i = 0; i < n; i++) {
          let sum = 0;
          for (let j = 0; j < samplesPerBar; j++) {
            const val = (dataArray[i * samplesPerBar + j] - 128) / 128;
            sum += val * val;
          }
          const rms = Math.sqrt(sum / samplesPerBar);
          const amp = Math.min(1, rms * 4); // scale up for visibility

          const x = i * (barW + 1);
          const barH = Math.max(2, amp * h * 0.85);
          const y = (h - barH) / 2;
          ctx.fillStyle = "#e94560";
          ctx.globalAlpha = 0.4 + 0.6 * amp;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, 1);
          ctx.fill();
        }
      } else {
        // Idle state — flat bars
        for (let i = 0; i < n; i++) {
          const x = i * (barW + 1);
          const barH = h * 0.05;
          const y = (h - barH) / 2;
          ctx.fillStyle = "#e94560";
          ctx.globalAlpha = 0.15;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, 1);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      frameRef.current = requestAnimationFrame(draw);
    };

    frameRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frameRef.current);
  }, [isActive, analyserRef]);

  return (
    <canvas
      ref={canvasRef}
      width={200}
      height={32}
      className="block h-8 w-[200px]"
    />
  );
};

/** Mini waveform player for reviewing a recorded take */
const ReviewWaveform: React.FC<{
  audioUrl: string;
  durationSeconds: number;
  waveform?: number[];
}> = ({ audioUrl, durationSeconds, waveform }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [progress, setProgress] = useState(0);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    const audio = new Audio(audioUrl);
    audio.preload = "auto";
    audioRef.current = audio;

    const onEnded = () => {
      setIsPlaying(false);
      setProgress(0);
    };
    const onReady = () => setIsReady(true);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("canplaythrough", onReady);

    return () => {
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("canplaythrough", onReady);
      audio.pause();
      audio.src = "";
    };
  }, [audioUrl]);

  useEffect(() => {
    if (!isPlaying) {
      cancelAnimationFrame(rafRef.current);
      return;
    }
    const tick = () => {
      const audio = audioRef.current;
      if (audio && durationSeconds > 0) {
        setProgress(Math.min(1, audio.currentTime / durationSeconds));
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isPlaying]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !isReady) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  const bars = waveform && waveform.length > 0 ? waveform : null;

  return (
    <button
      onClick={togglePlay}
      className="flex h-10 items-center gap-2.5 rounded-app bg-app-raised px-3 transition-colors hover:bg-black/10"
    >
      <div className="flex h-5 w-5 shrink-0 items-center justify-center text-ink-2">
        {isPlaying ? (
          <Pause className="h-3.5 w-3.5 fill-current" />
        ) : (
          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
        )}
      </div>
      {bars ? (
        <div className="flex h-7 w-[120px] items-end gap-px overflow-hidden">
          {bars.map((peak, i) => {
            const barProgress = i / bars.length;
            const isPast = barProgress <= progress;
            return (
              <div
                key={i}
                className={`min-w-0 flex-1 rounded-[1px] ${isPast ? "bg-red-400" : "bg-neutral-500"}`}
                style={{
                  height: `${Math.max(10, peak * 100)}%`,
                }}
              />
            );
          })}
        </div>
      ) : (
        <div className="relative h-1 w-[120px] rounded-full bg-black/15">
          <div
            className="absolute left-0 top-0 h-full rounded-full bg-red-400"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      )}
    </button>
  );
};

export const VoiceoverOverlay: React.FC<{
  voState: VoiceoverState;
  selectedMic: MicDevice | null;
  mics: MicDevice[];
  recDuration: number;
  countdownValue: number;
  analyserRef: React.RefObject<AnalyserNode | null>;
  pendingAudioUrl?: string;
  pendingDuration?: number;
  pendingWaveform?: number[];
  onSelectMic: (mic: MicDevice) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onKeepTake: () => void;
  onRestartTake: () => void;
  onClose: () => void;
}> = ({
  voState,
  selectedMic,
  mics,
  recDuration,
  countdownValue,
  analyserRef,
  pendingAudioUrl,
  pendingDuration,
  pendingWaveform,
  onSelectMic,
  onStartRecording,
  onStopRecording,
  onKeepTake,
  onRestartTake,
  onClose,
}) => {
  const [showMicPicker, setShowMicPicker] = useState(false);
  const micPickerRef = useRef<HTMLDivElement>(null);

  // Close mic picker on outside click
  useEffect(() => {
    if (!showMicPicker) return;
    const handler = (e: MouseEvent) => {
      if (
        micPickerRef.current &&
        !micPickerRef.current.contains(e.target as Node)
      ) {
        setShowMicPicker(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showMicPicker]);

  if (voState === "idle") return null;

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  return (
    <>
      {voState === "countdown" && <VoiceoverCountdown value={countdownValue} />}
      {createPortal(
        <div
          style={{ zIndex: Z_INDEX_VOICEOVER_OVERLAY }}
          className="fixed bottom-6 left-1/2 -translate-x-1/2"
        >
          <div className="flex items-center gap-3 rounded-app-card border border-app-hairline-strong bg-app-surface px-4 py-3 shadow-2xl">
            {/* Mic selector button */}
            <div className="relative" ref={micPickerRef}>
              <button
                onClick={() => setShowMicPicker((v) => !v)}
                className="flex h-10 items-center gap-1 rounded-app bg-app-raised px-3 text-ink-2 transition-colors hover:bg-black/10 hover:text-ink"
                title={selectedMic?.label ?? "Select microphone"}
              >
                <Mic className="h-4 w-4" />
                <Settings className="h-3 w-3" />
              </button>

              {/* Mic picker popover */}
              {showMicPicker && (
                <div className="absolute bottom-14 left-1/2 -translate-x-1/2 min-w-[280px] rounded-app-card border border-app-hairline-strong bg-app-surface p-2 shadow-2xl">
                  {mics.map((mic) => (
                    <button
                      key={mic.id}
                      onClick={() => {
                        onSelectMic(mic);
                        setShowMicPicker(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-app px-3 py-2.5 text-left text-xs transition-colors ${
                        selectedMic?.id === mic.id
                          ? "bg-red-500/10 text-ink"
                          : "text-ink-2 hover:bg-app-raised"
                      }`}
                    >
                      <Mic
                        className={`h-3.5 w-3.5 shrink-0 ${selectedMic?.id === mic.id ? "text-red-600" : "text-ink-3"}`}
                      />
                      <span className="flex-1">{mic.label}</span>
                      {mic.isDefault && (
                        <span className="rounded bg-app-raised px-1.5 py-0.5 text-[10px] text-ink-3">
                          Default
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Center content — changes per state */}
            {voState === "ready" && (
              <button
                onClick={onStartRecording}
                className="flex h-12 items-center gap-2 rounded-app bg-red-600 px-8 font-semibold text-white transition-colors hover:bg-red-500"
              >
                <div className="h-2.5 w-2.5 rounded-full bg-white" />
                Record
              </button>
            )}

            {voState === "countdown" && (
              <div className="flex h-12 items-center gap-2 rounded-app bg-red-600/50 px-8 font-semibold text-ink">
                <div className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" />
                Starting...
              </div>
            )}

            {voState === "recording" && (
              <div className="flex items-center gap-3">
                <LiveVisualizer isActive analyserRef={analyserRef} />
                <span className="min-w-[48px] text-center text-sm font-semibold tabular-nums text-red-600">
                  {formatTime(recDuration)}
                </span>
                <button
                  onClick={onStopRecording}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-red-600 text-white transition-colors hover:bg-red-500"
                  title="Stop recording"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              </div>
            )}

            {voState === "review" && (
              <div className="flex items-center gap-3">
                {pendingAudioUrl && (
                  <ReviewWaveform
                    audioUrl={pendingAudioUrl}
                    durationSeconds={pendingDuration ?? 0}
                    waveform={pendingWaveform}
                  />
                )}
                <button
                  onClick={onRestartTake}
                  className="flex h-10 items-center gap-1.5 rounded-app border border-red-500/30 px-5 text-sm font-medium text-red-600 transition-colors hover:bg-red-500/10"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restart
                </button>
                <button
                  onClick={onKeepTake}
                  className="flex h-10 items-center gap-1.5 rounded-app bg-app-accent px-5 text-sm font-semibold text-white transition-colors hover:brightness-110"
                >
                  <Check className="h-3.5 w-3.5" />
                  Done
                </button>
              </div>
            )}

            {/* Close button */}
            <button
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-app text-ink-3 transition-colors hover:bg-app-raised hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};
