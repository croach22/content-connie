import { useSyncExternalStore } from "react";
import { EditorStarterAsset } from "../assets/assets";
import { getObject } from "./indexeddb";

const opens: Record<string, Promise<string | null>> = {};
let localUrls: Record<string, string> = {};

let subscribeToChangeCallbacks: (() => void)[] = [];

export const isAssetCached = (
  keys: IDBValidKey[],
  asset: EditorStarterAsset,
): boolean => {
  return keys.some((key) => String(key) === asset.id);
};

const updateLocalUrls = (assetId: string, url: string) => {
  localUrls = { ...localUrls, [assetId]: url };
  subscribeToChangeCallbacks.forEach((fn) => fn());
};

/**
 * Invalidate a cached blob URL so the next loadToBlobUrlOnce call
 * re-reads from IndexedDB and creates a fresh blob URL.
 */
export const invalidateBlobUrl = (assetId: string) => {
  delete opens[assetId];
  if (localUrls[assetId]) {
    const oldUrl = localUrls[assetId];
    delete localUrls[assetId];
    setTimeout(() => URL.revokeObjectURL(oldUrl), 5000);
  }
};

const loadFromAssetToLocalUrl = async (asset: EditorStarterAsset) => {
  const blob = await getObject({ key: asset.id });
  if (!blob) {
    return null;
  }

  const url = URL.createObjectURL(blob);
  updateLocalUrls(asset.id, url);

  return url;
};

export const setLocalUrl = (assetId: string, url: string) => {
  localUrls = { ...localUrls, [assetId]: url };
  subscribeToChangeCallbacks.forEach((fn) => fn());
};

// Remote sources always stream; the only blobs in the cache are assets the
// user just added locally, adopted here so they're usable before their
// upload/transcode completes.
export const loadToBlobUrlOnce = (asset: EditorStarterAsset) => {
  if (opens[asset.id] !== undefined) {
    return opens[asset.id];
  }

  if (localUrls[asset.id]) {
    return Promise.resolve();
  }

  if (!asset.remoteUrl && asset.type === "caption") {
    return Promise.resolve();
  }

  opens[asset.id] = loadFromAssetToLocalUrl(asset);
  return opens[asset.id];
};

const getLocalUrls = () => {
  return localUrls;
};

export const useLocalUrls = () => {
  return useSyncExternalStore(
    (cb) => {
      subscribeToChangeCallbacks.push(cb);

      return () => {
        subscribeToChangeCallbacks = subscribeToChangeCallbacks.filter(
          (fn) => fn !== cb,
        );
      };
    },
    getLocalUrls,
    getLocalUrls,
  );
};
