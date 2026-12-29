import { useEffect, useSyncExternalStore } from "react";
import { getRemotionEnvironment } from "remotion";
import { proxyUrl } from "@/local/project-format";
import { useHasProxy } from "@/local/proxy-mode";
import { EditorStarterAsset } from "../assets/assets";
import { useLocalUrls } from "../caching/load-to-blob-url";

export const findAssetById = (
  assets: Record<string, EditorStarterAsset>,
  id: string,
): EditorStarterAsset | undefined => {
  return assets[id];
};

export const usePreferredLocalUrl = (
  asset: EditorStarterAsset,
): string | null => {
  const localUrls = useLocalUrls();

  // Always prefer local URL if available
  if (localUrls[asset.id]) {
    return localUrls[asset.id];
  }

  // Fall back to remote URL
  if (asset.remoteUrl) {
    return asset.remoteUrl;
  }

  return null;
};

/**
 * Like usePreferredLocalUrl, but for video/audio playback.
 * Remote sources always stream; a local URL only exists for assets the user
 * just added, before their upload/transcode completes.
 */
export const usePlaybackUrl = (asset: EditorStarterAsset): string | null => {
  const localUrls = useLocalUrls();
  const rendering = getRemotionEnvironment().isRendering;
  const path = asset.type === "video" && asset.path && !rendering ? asset.path : null;
  const hasProxy = useHasProxy(path);

  // Connie: preview only; a render always plays the original.
  const url = path && hasProxy ? proxyUrl(window.location.origin, path) : (localUrls[asset.id] || asset.remoteUrl || null);
  const reachable = useReachable(rendering || !url || url.startsWith("blob:") ? null : url);
  return reachable ? url : null;
};

// Each media URL is fetched once before its <video>/<audio> mounts. Remotion's buffering calls load() again on every
// "error", so a file that answers 403/404 would otherwise be re-requested hundreds of times a second. Three tries a
// second apart; then its items play nothing and the player names the file (MediaProblems).
type Reach = "checking" | "ok" | { url: string; why: string };
const reach = new Map<string, Reach>();
let problems: { url: string; why: string }[] = [];
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

const check = (url: string) => {
  if (reach.has(url)) return;
  reach.set(url, "checking");
  void (async () => {
    let why = "";
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, 1000));
      try {
        const r = await fetch(url, { headers: { Range: "bytes=0-0" } });
        void r.body?.cancel();
        if (r.ok) return reach.set(url, "ok"), listeners.forEach((l) => l());
        why = r.status === 404 ? "the file isn't there (moved, or its drive unplugged?)" : r.status === 403 ? "it's outside the folders in Settings" : `the app answered ${r.status}`;
      } catch {
        why = "the app isn't answering";
      }
    }
    const failed = { url, why };
    reach.set(url, failed);
    problems = [...problems, failed];
    listeners.forEach((l) => l());
  })();
};

const useReachable = (url: string | null) => {
  const state = useSyncExternalStore(subscribe, () => (url ? reach.get(url) : "ok"));
  useEffect(() => {
    if (url) check(url);
  }, [url]);
  return state === "ok";
};

// Files the preview couldn't open, for the player to name.
export const useMediaProblems = () => useSyncExternalStore(subscribe, () => problems);

export const useRequireLocalUrl = (asset: EditorStarterAsset) => {
  const localUrls = useLocalUrls();

  // Always prefer local URL if available
  if (localUrls[asset.id]) {
    return localUrls[asset.id];
  }

  return null;
};
