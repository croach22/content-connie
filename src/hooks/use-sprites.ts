import { SpriteSheet, loadSpriteSheets } from "@/utils/trickplay";
import { useEffect, useState } from "react";

type Status = "idle" | "loading" | "ready" | "error";

interface SheetState<T> {
  status: Status;
  data: T | null;
  error: Error | null;
}

// This avoids duplicate network fetches while the tab is open
const sheetCache = new Map<string, Promise<SpriteSheet[]>>();

/**
 * The duration is part of the key, not just the URL.
 *
 * Sheet timings are derived from it (see `loadSpriteSheets`), so two callers
 * asking for the same manifest with and without a duration want genuinely
 * different results. Keying on the URL alone would serve whichever of them
 * happened to ask first — including serving un-rescaled, drifting sheets to a
 * caller that did supply a duration.
 */
const cacheKeyFor = (trickUrl: string, durationInSeconds?: number | null) =>
  durationInSeconds != null && Number.isFinite(durationInSeconds)
    ? `${trickUrl}::${durationInSeconds}`
    : trickUrl;

const getOrCreateSheetPromise = (
  trickUrl: string,
  durationInSeconds?: number | null,
) => {
  const key = cacheKeyFor(trickUrl, durationInSeconds);
  let p = sheetCache.get(key);
  if (!p) {
    p = loadSpriteSheets(trickUrl, durationInSeconds);
    sheetCache.set(key, p);
  }
  return p;
};

/**
 * Cache-backed load. Same memoisation `useSpriteSheets` gets, for callers that
 * are outside React state but still shouldn't re-fetch a manifest they already
 * hold — notably effects whose dependencies include a freshly-built Map.
 */
export const loadSpriteSheetsCached = (
  trickUrl: string,
  durationInSeconds?: number | null,
): Promise<SpriteSheet[]> =>
  getOrCreateSheetPromise(trickUrl, durationInSeconds);

export const prefetchSpriteSheets = (
  trickUrl: string | undefined,
  durationInSeconds?: number | null,
) => {
  if (!trickUrl) {
    return;
  }

  return getOrCreateSheetPromise(trickUrl, durationInSeconds).catch(() => {
    // Ignore errors for prefetch, hook will surface them if needed
  });
};

// Multi-sheet hook
export function useSpriteSheets(
  trickUrl: string | undefined,
  /**
   * The source's real duration. Without it the sheets drift further the deeper
   * into a long source you look — see `loadSpriteSheets`. Pass it wherever the
   * asset is in hand.
   */
  durationInSeconds?: number | null,
): SheetState<SpriteSheet[]> {
  const [state, setState] = useState<SheetState<SpriteSheet[]>>({
    status: trickUrl ? "loading" : "idle",
    data: null,
    error: null,
  });

  useEffect(() => {
    if (!trickUrl) return;

    let cancelled = false;
    getOrCreateSheetPromise(trickUrl, durationInSeconds)
      .then((sheets) => {
        if (cancelled) return;
        setState({ status: "ready", data: sheets, error: null });
      })
      .catch((err) => {
        if (cancelled) return;
        setState({ status: "error", data: null, error: err });
      });

    return () => {
      cancelled = true;
    };
  }, [trickUrl, durationInSeconds]);

  return state;
}

// Legacy single-sheet hook – returns the FIRST sheet
export function useSpriteMeta(
  trickUrl: string | undefined,
  durationInSeconds?: number | null,
): SheetState<SpriteSheet> {
  const { status, data, error } = useSpriteSheets(trickUrl, durationInSeconds);

  return {
    status,
    data: data ? data[0] : null, // first sheet = legacy SpriteMeta
    error,
  };
}

export type SpriteMeta = SpriteSheet;
