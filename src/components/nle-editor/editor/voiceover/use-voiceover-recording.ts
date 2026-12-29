import { useCallback, useEffect, useRef, useState } from "react";
import type { PlayerRef } from "@remotion/player";

export type VoiceoverState =
  | "idle"
  | "ready"
  | "countdown"
  | "recording"
  | "review";

export interface MicDevice {
  id: string;
  label: string;
  isDefault?: boolean;
}

export function useVoiceoverRecording(
  playerRef: React.RefObject<PlayerRef | null>,
) {
  const [voState, setVoState] = useState<VoiceoverState>("idle");
  const [mics, setMics] = useState<MicDevice[]>([]);
  const [selectedMic, setSelectedMic] = useState<MicDevice | null>(null);
  const [recDuration, setRecDuration] = useState(0);
  const [recordStartFrame, setRecordStartFrame] = useState<number | null>(null);
  const recordStartFrameRef = useRef<number>(0);
  const [countdownValue, setCountdownValue] = useState(3);

  const recStartTimeRef = useRef<number>(0);
  const rafRef = useRef<number>(0);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wasMutedBeforeRecording = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const refreshMics = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = devices.filter(
        (d) => d.kind === "audioinput" && d.deviceId,
      );
      const micList: MicDevice[] = audioInputs.map((d, i) => ({
        id: d.deviceId,
        label: d.label || `Microphone ${i + 1}`,
        isDefault: d.deviceId === "default" || i === 0,
      }));
      setMics(micList);
      setSelectedMic((prev) => {
        if (prev && micList.some((m) => m.id === prev.id)) return prev;
        return micList[0] ?? null;
      });
    } catch {
      // no devices
    }
  }, []);

  useEffect(() => {
    refreshMics();
    navigator.mediaDevices?.addEventListener("devicechange", refreshMics);
    return () => {
      navigator.mediaDevices?.removeEventListener("devicechange", refreshMics);
    };
  }, [refreshMics]);

  // Player sync: pause on idle/ready/review, restore mute
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    if (voState === "idle" || voState === "ready" || voState === "review") {
      if (player.isPlaying()) player.pause();
      if (!wasMutedBeforeRecording.current && player.isMuted()) {
        player.unmute();
      }
    }
  }, [voState, playerRef]);

  // Recording duration via wall-clock time
  useEffect(() => {
    if (voState === "recording") {
      recStartTimeRef.current = performance.now();
      const tick = () => {
        const elapsed = (performance.now() - recStartTimeRef.current) / 1000;
        setRecDuration(elapsed);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    }
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [voState]);

  // Countdown timer
  useEffect(() => {
    if (voState !== "countdown") return;

    setCountdownValue(3);
    let count = 3;
    countdownTimerRef.current = setInterval(() => {
      count -= 1;
      if (count <= 0) {
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        startMicRecording().then(() => {
          const player = playerRef.current;
          if (player) {
            wasMutedBeforeRecording.current = player.isMuted();
            if (!player.isMuted()) player.mute();
            const frame = player.getCurrentFrame();
            recordStartFrameRef.current = frame;
            setRecordStartFrame(frame);
            player.play();
          } else {
            recordStartFrameRef.current = 0;
            setRecordStartFrame(0);
          }
          setVoState("recording");
        });
      } else {
        setCountdownValue(count);
      }
    }, 1000);

    return () => {
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voState]);

  const startMicRecording = useCallback(async () => {
    const deviceId = selectedMic?.id;
    const constraints: MediaStreamConstraints = {
      audio:
        deviceId && deviceId !== "default"
          ? { deviceId: { exact: deviceId } }
          : true,
    };

    chunksRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.3;
      source.connect(analyser);
      analyserRef.current = analyser;

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.start(100);
      refreshMics();
    } catch (err) {
      console.error("Mic access denied:", err);
    }
  }, [selectedMic?.id, refreshMics]);

  const stopMicRecording = useCallback((): Promise<{
    audioUrl?: string;
    audioBlob?: Blob;
  }> => {
    analyserRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    return new Promise((resolve) => {
      const recorder = mediaRecorderRef.current;

      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = () => {
          if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
          }
          if (chunksRef.current.length > 0) {
            const blob = new Blob(chunksRef.current, { type: "audio/webm" });
            const audioUrl = URL.createObjectURL(blob);
            chunksRef.current = [];
            resolve({ audioUrl, audioBlob: blob });
          } else {
            resolve({});
          }
        };
        recorder.stop();
      } else {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
        resolve({});
      }
    });
  }, []);

  const openOverlay = useCallback(
    async (currentFrame: number) => {
      recordStartFrameRef.current = currentFrame;
      setRecordStartFrame(currentFrame);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        stream.getTracks().forEach((t) => t.stop());
        await refreshMics();
      } catch {
        // denied
      }
      setVoState("ready");
    },
    [refreshMics],
  );

  const selectMic = useCallback((mic: MicDevice) => {
    setSelectedMic(mic);
  }, []);

  const startRecording = useCallback(() => {
    setRecDuration(0);
    setVoState("countdown");
  }, []);

  const stopRecording = useCallback(async () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    const startFrame = recordStartFrame ?? 0;
    const { audioUrl, audioBlob } = await stopMicRecording();

    setRecDuration(0);
    setVoState("review");

    // Use actual decoded audio duration — player frames are unreliable
    // because Remotion may play at variable speed
    let durationSeconds = (performance.now() - recStartTimeRef.current) / 1000;
    if (audioBlob) {
      try {
        const ctx = new AudioContext();
        const buf = await ctx.decodeAudioData(await audioBlob.arrayBuffer());
        durationSeconds = buf.duration;
        ctx.close();
      } catch {
        // fallback to wall-clock
      }
    }

    return { durationSeconds, startFrame, audioUrl, audioBlob };
  }, [recordStartFrame, stopMicRecording]);

  const keepTake = useCallback(() => {
    setVoState("ready");
  }, []);

  const restartTake = useCallback(() => {
    const startFrame = recordStartFrame ?? 0;
    playerRef.current?.seekTo(startFrame);
    setVoState("ready");
  }, [recordStartFrame, playerRef]);

  const closeOverlay = useCallback(async () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    await stopMicRecording();
    setVoState("idle");
    setRecDuration(0);
  }, [stopMicRecording]);

  return {
    voState,
    selectedMic,
    recDuration,
    recordStartFrame,
    recordStartFrameRef,
    countdownValue,
    mics,
    analyserRef,
    openOverlay,
    selectMic,
    startRecording,
    stopRecording,
    keepTake,
    restartTake,
    closeOverlay,
  };
}
