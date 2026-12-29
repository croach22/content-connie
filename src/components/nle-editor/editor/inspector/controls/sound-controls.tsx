import React, { useEffect, useState } from "react";
import { swapSound } from "@/local/add-local-media";
import { AudioItem } from "../../items/audio/audio-item-type";
import { usePreferredLocalUrl } from "../../utils/find-asset-by-id";
import { getAudioData } from "../../utils/get-audio-data";
import {
  useAssetFromItem,
  useDimensions,
  useFps,
  useWriteContext,
} from "../../utils/use-context";
import { InspectorGroup } from "../components/inspector-group";

// A sound's Details: a large waveform of the part that plays, and Swap for the other files on
// the Sound effects shelf (Settings › Sound effects). Swap keeps start, volume and fades.

const BARS = 72;

export const SoundWaveform: React.FC<{ item: AudioItem }> = ({ item }) => {
  const asset = useAssetFromItem(item);
  const url = usePreferredLocalUrl(asset);
  const { fps } = useFps();
  const [bars, setBars] = useState<number[] | null>(null);
  const start = item.audioStartFromInSeconds;
  const length = (item.durationInFrames / fps) * item.playbackRate;

  useEffect(() => {
    if (!url || asset.type !== "audio") return;
    let live = true;
    getAudioData(url, asset.waveformIndex ?? null, asset.durationInSeconds)
      .then((data) => {
        const samples = data.channelWaveforms[0];
        const per = samples.length / data.durationInSeconds;
        const a = Math.floor(start * per);
        const b = Math.min(samples.length, Math.ceil((start + length) * per));
        const out: number[] = [];
        for (let i = 0; i < BARS; i++) {
          let peak = 0;
          const from = a + Math.floor(((b - a) * i) / BARS);
          const to = Math.max(
            from + 1,
            a + Math.floor(((b - a) * (i + 1)) / BARS),
          );
          for (let j = from; j < to; j++)
            peak = Math.max(peak, Math.abs(samples[j] ?? 0));
          out.push(peak);
        }
        const top = Math.max(...out, 0.001);
        if (live) setBars(out.map((v) => v / top));
      })
      .catch(() => live && setBars([]));
    return () => {
      live = false;
    };
  }, [url, asset, start, length]);

  return (
    <div className="mx-3 my-2 flex h-16 items-center gap-[2px] rounded-[8px] bg-app-well px-2">
      {(bars ?? Array(BARS).fill(0.04)).map((v, i) => (
        <div
          key={i}
          className="flex-1 rounded-full bg-app-accent"
          style={{
            height: `${Math.max(4, v * 100)}%`,
            opacity: bars ? 0.85 : 0.2,
          }}
        />
      ))}
    </div>
  );
};

type ShelfFile = { path: string; name: string };

export const SwapSound: React.FC<{ item: AudioItem }> = ({ item }) => {
  const asset = useAssetFromItem(item);
  const { setState } = useWriteContext();
  const { fps } = useFps();
  const { compositionWidth, compositionHeight } = useDimensions();
  const [shelf, setShelf] = useState<{
    roots: string[];
    files: ShelfFile[];
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/catalog/shelf?kind=sfx")
      .then((r) => (r.ok ? r.json() : null))
      .then(setShelf)
      .catch(() => setShelf(null));
  }, []);

  const path = asset.path ?? "";
  if (!shelf || !shelf.roots.some((r) => path.startsWith(r + "/"))) return null;
  const label = (name: string) =>
    name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");

  return (
    <InspectorGroup id="audio.swap" title="Swap for">
      <div className="flex flex-wrap gap-1 rounded-[8px] bg-app-well p-1">
        {shelf.files.map((f) => {
          const on = f.path === path;
          return (
            <button
              key={f.path}
              type="button"
              disabled={on || busy !== null}
              onClick={() => {
                setBusy(f.path);
                setError("");
                swapSound({
                  itemId: item.id,
                  filePath: f.path,
                  setState,
                  fps,
                  compositionWidth,
                  compositionHeight,
                })
                  .catch((e) => setError(String(e.message ?? e)))
                  .finally(() => setBusy(null));
              }}
              className={`h-7 rounded-[6px] px-2.5 text-[12px] ${on ? "bg-white font-medium text-ink shadow-sm" : "text-ink-2 hover:text-ink disabled:opacity-60"}`}
            >
              {busy === f.path ? "…" : label(f.name)}
            </button>
          );
        })}
        {error && (
          <p className="w-full px-1 text-[11px] text-red-600">{error}</p>
        )}
      </div>
    </InspectorGroup>
  );
};
