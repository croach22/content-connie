import {
  CACHE_VERSION,
  DB_NAME,
  DB_OBJECT_STORE_NAME,
  DB_VERSION,
} from "./constants";

// --- DB Connection ---

const CACHE_VERSION_KEY = "editor-starter-cache-version";

const deleteDatabase = (): Promise<void> => {
  return new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(new Error("Failed to delete IndexedDB"));
    req.onblocked = () => resolve();
  });
};

/**
 * Check if the cache version has changed since the last open.
 * If so, delete the database so it gets recreated with a fresh schema.
 */
const ensureCacheVersion = async (): Promise<void> => {
  try {
    const stored = localStorage.getItem(CACHE_VERSION_KEY);
    if (stored !== CACHE_VERSION) {
      console.info(
        `Cache version changed (${stored} → ${CACHE_VERSION}), clearing IndexedDB cache`,
      );
      await deleteDatabase();
      localStorage.setItem(CACHE_VERSION_KEY, CACHE_VERSION);
    }
  } catch {
    // localStorage may be unavailable (e.g. private browsing) — skip check
  }
};

let opened: Promise<IDBDatabase> | null = null;

const openIndexedDb = (isRetry = false): Promise<IDBDatabase> => {
  const { promise, reject, resolve } = Promise.withResolvers<IDBDatabase>();
  const rq = indexedDB.open(DB_NAME, DB_VERSION);

  const recoverOrReject = async (error: Error) => {
    opened = null;
    if (isRetry) {
      reject(error);
      return;
    }
    try {
      console.warn(
        "IndexedDB open failed, deleting and retrying:",
        error.message,
      );
      await deleteDatabase();
      resolve(await openIndexedDb(true));
    } catch (retryErr) {
      reject(retryErr);
    }
  };

  rq.onupgradeneeded = (event) => {
    try {
      const db = rq.result;

      // Create the assets store if upgrading from nothing
      if (event.oldVersion < 1) {
        db.createObjectStore(DB_OBJECT_STORE_NAME, { autoIncrement: false });
      }
    } catch (err) {
      recoverOrReject(new Error(`Failed to upgrade database: ${err}`));
    }
  };

  rq.onsuccess = () => {
    try {
      const db = rq.result;

      // Set up close handler to reset connection state
      db.onclose = () => {
        opened = null;
      };

      // Set up error handler
      db.onerror = () => {
        opened = null;
      };

      resolve(db);
    } catch (err) {
      recoverOrReject(new Error(`Failed to open database: ${err}`));
    }
  };

  rq.onerror = () => {
    const error = rq.error?.message ?? "Unknown error";
    recoverOrReject(new Error(`Failed to open IndexedDB: ${error}`));
  };

  rq.onblocked = () => {
    opened = null;
    reject(new Error("Database is blocked by another connection"));
  };

  return promise;
};

const getIndexedDbInstance = (): Promise<IDBDatabase> => {
  if (opened) {
    return opened;
  }

  opened = ensureCacheVersion().then(() => openIndexedDb());
  return opened;
};

// --- Transaction helpers ---

const prepareTransaction = async (
  transactionMode: IDBTransactionMode,
  storeNames: string | string[] = DB_OBJECT_STORE_NAME,
  retryCount = 0,
): Promise<{
  objectStore: IDBObjectStore;
  getStore: (name: string) => IDBObjectStore;
  waitForCompletion: () => Promise<void>;
}> => {
  try {
    const db = await getIndexedDbInstance();
    const { promise, reject, resolve } = Promise.withResolvers<void>();

    const stores = Array.isArray(storeNames) ? storeNames : [storeNames];
    const transaction = db.transaction(stores, transactionMode);

    transaction.onerror = () => {
      reject(new Error("Transaction failed"));
    };

    transaction.onabort = () => {
      reject(new Error("Transaction aborted"));
    };

    transaction.oncomplete = () => {
      resolve();
    };

    const objectStore = transaction.objectStore(stores[0]);
    return {
      objectStore,
      getStore: (name: string) => transaction.objectStore(name),
      waitForCompletion: () => promise,
    };
  } catch (error) {
    if (
      error instanceof DOMException &&
      error.name === "InvalidStateError" &&
      retryCount < 2
    ) {
      opened = null;
      return prepareTransaction(transactionMode, storeNames, retryCount + 1);
    }

    throw error;
  }
};

const waitForRequestCompletion = async <T>(transaction: IDBRequest<T>) => {
  const { promise, reject, resolve } = Promise.withResolvers<T>();
  transaction.onsuccess = () => {
    resolve(transaction.result as T);
  };
  transaction.onerror = () => {
    reject(new Error("Transaction failed"));
  };
  return promise;
};

// --- Voiceover waveform persistence ---
// We store the 40-bar client-extracted waveform under a `waveform:${itemId}`
// key so it survives page reloads until the server-generated waveform_index
// arrives via polling.

const voiceoverWaveformKey = (itemId: string) => `waveform:${itemId}`;

export const cacheVoiceoverWaveform = async ({
  itemId,
  waveform,
}: {
  itemId: string;
  waveform: number[];
}) => {
  const { objectStore, waitForCompletion } =
    await prepareTransaction("readwrite");

  const value = new Blob([JSON.stringify(waveform)], {
    type: "application/json",
  });
  const request = objectStore.put(value, voiceoverWaveformKey(itemId));
  await waitForRequestCompletion(request);
  await waitForCompletion();
};

export const getVoiceoverWaveform = async (
  itemId: string,
): Promise<number[] | null> => {
  const { objectStore, waitForCompletion } =
    await prepareTransaction("readonly");

  const value = (await getCachedAsset({
    objectStore,
    assetId: voiceoverWaveformKey(itemId),
  })) as Blob | undefined;
  await waitForCompletion();

  if (!value) return null;

  try {
    const text = await value.text();
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? (parsed as number[]) : null;
  } catch {
    return null;
  }
};

export const deleteVoiceoverWaveform = async (itemId: string) => {
  const { objectStore, waitForCompletion } =
    await prepareTransaction("readwrite");

  const request = objectStore.delete(voiceoverWaveformKey(itemId));
  await waitForRequestCompletion(request);
  await waitForCompletion();
};

// --- Original whole-file asset operations (backward compatible) ---

export const cacheAssetLocally = async ({
  assetId,
  value,
}: {
  assetId: string;
  value: Blob;
}) => {
  const { objectStore, waitForCompletion } =
    await prepareTransaction("readwrite");

  const request = objectStore.put(value, assetId);
  await waitForRequestCompletion(request);
  await waitForCompletion();
  updateKeys();
};

export const deleteCachedAsset = async ({ assetId }: { assetId: string }) => {
  const { objectStore, waitForCompletion } =
    await prepareTransaction("readwrite");

  const request = objectStore.delete(assetId);
  await waitForRequestCompletion(request);

  await waitForCompletion();
  updateKeys();
};

const getCachedAsset = ({
  objectStore,
  assetId,
}: {
  objectStore: IDBObjectStore;
  assetId: string;
}) => {
  const request = objectStore.get(assetId);
  return waitForRequestCompletion(request);
};

const getKeysFromObjectStore = async ({
  objectStore,
}: {
  objectStore: IDBObjectStore;
}) => {
  const request = objectStore.getAllKeys();
  await waitForRequestCompletion(request);
  return request.result as IDBValidKey[];
};

export const getObject = async ({ key }: { key: string }) => {
  const { objectStore, waitForCompletion } =
    await prepareTransaction("readonly");

  const asset = await getCachedAsset({ objectStore, assetId: key });
  await waitForCompletion();
  return asset;
};

export const getKeys = async () => {
  const { objectStore, waitForCompletion } =
    await prepareTransaction("readonly");

  const keys = await getKeysFromObjectStore({ objectStore });
  await waitForCompletion();
  return keys;
};

// --- Key subscription system (unchanged) ---

let keys: IDBValidKey[] | null = null;
let keysChangedFunctions: (() => void)[] = [];

export const onKeysChanged = (fn: () => void) => {
  keysChangedFunctions.push(fn);
  return () => {
    keysChangedFunctions = keysChangedFunctions.filter((f) => f !== fn);
  };
};

const updateKeys = async () => {
  if (typeof window === "undefined") {
    return;
  }

  keys = await getKeys();
  keysChangedFunctions.forEach((fn) => fn());
};

export const getKeysCache = () => {
  if (keys === null) {
    return null;
  }
  return keys;
};

updateKeys();
