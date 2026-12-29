export const DB_NAME = "editor-starter-assets";
export const DB_VERSION = 2;
export const DB_OBJECT_STORE_NAME = "assets";

// Bump this to force all users to clear their IndexedDB cache on next load.
// This is useful when a deploy changes the data format stored in the cache.
// "4": remote assets stream and are no longer downloaded into the cache;
// purges previously downloaded blobs. The store now only holds assets the
// user added locally (pre-upload) and voiceover waveforms.
export const CACHE_VERSION = "4";
