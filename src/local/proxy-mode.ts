// Preview plays a file's 540p proxy when one has been built, the original otherwise. Exports always use originals.
// Asked once per file per page load, so a proxy finishing mid-playback can't swap the file under the player.
import { useSyncExternalStore } from "react";

const ready = new Map<string, boolean>();
const listeners = new Set<() => void>();

const ask = (path: string) => {
  ready.set(path, false);
  void fetch(`/api/proxy?path=${encodeURIComponent(path)}`)
    .then((r) => r.json())
    .then((j) => {
      if (j.status !== "ready") return;
      ready.set(path, true);
      listeners.forEach((l) => l());
    })
    .catch(() => {});
};

// `path` is null for anything that has no proxy (audio, images, the renderer).
export const useHasProxy = (path: string | null) =>
  useSyncExternalStore(
    (l) => {
      if (path && !ready.has(path)) ask(path);
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (path ? (ready.get(path) ?? false) : false),
    () => false,
  );
