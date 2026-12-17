import type { OfflineMutation } from "../types";
import { getCurrentUserId } from "./authSession";

const DATABASE_NAME = "endgame-grocery-offline";
const DATABASE_VERSION = 1;
const CACHE_STORE = "resource_cache";
const QUEUE_STORE = "offline_queue";
export const OFFLINE_QUEUE_CHANGED_EVENT = "endgame_grocery.offline_queue_changed";

let databasePromise: Promise<IDBDatabase | null> | undefined;
const memoryCache = new Map<string, unknown>();
const memoryQueue = new Map<string, OfflineMutation>();

interface CachedResourceEntry {
  key: string;
  value: unknown;
}

/**
 * Cached resources are stored per user: another account on the same device must never read the
 * lists of the previous one. A signed-out visitor gets a scope of its own that holds nothing.
 */
function scopedKey(key: string): string {
  return `${getCurrentUserId()}\u0000${key}`;
}

/** The queue is shared storage; each user only ever sees and replays their own mutations. */
function belongsToCurrentUser(mutation: OfflineMutation): boolean {
  const userId = getCurrentUserId();

  return Boolean(userId) && mutation.userId === userId;
}

function withOwner(mutation: OfflineMutation): OfflineMutation {
  return mutation.userId ? mutation : { ...mutation, userId: getCurrentUserId() };
}

function supportsIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (!supportsIndexedDb()) {
    return Promise.resolve(null);
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;

        if (!database.objectStoreNames.contains(CACHE_STORE)) {
          database.createObjectStore(CACHE_STORE, { keyPath: "key" });
        }

        if (!database.objectStoreNames.contains(QUEUE_STORE)) {
          database.createObjectStore(QUEUE_STORE, { keyPath: "id" });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB."));
    });
  }

  return databasePromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function createTransactionPromise(
  storeName: string,
  mode: IDBTransactionMode,
  callback: (store: IDBObjectStore, resolve: () => void, reject: (reason?: unknown) => void) => void
): Promise<void> {
  return openDatabase().then((database) => {
    if (!database) {
      return;
    }

    return new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const store = transaction.objectStore(storeName);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted."));

      callback(store, resolve, reject);
    });
  });
}

function dispatchQueueChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(OFFLINE_QUEUE_CHANGED_EVENT));
  }
}

export async function readCachedResource(key: string): Promise<unknown> {
  const storageKey = scopedKey(key);

  if (!supportsIndexedDb()) {
    return memoryCache.get(storageKey) ?? null;
  }

  const database = await openDatabase();

  if (!database) {
    return null;
  }

  const transaction = database.transaction(CACHE_STORE, "readonly");
  const store = transaction.objectStore(CACHE_STORE);
  const entry = await requestToPromise<CachedResourceEntry | undefined>(store.get(storageKey));

  return entry?.value ?? null;
}

export async function writeCachedResource(key: string, value: unknown): Promise<void> {
  const storageKey = scopedKey(key);

  if (!supportsIndexedDb()) {
    memoryCache.set(storageKey, value);
    return;
  }

  await createTransactionPromise(CACHE_STORE, "readwrite", (store, resolve, reject) => {
    requestToPromise(store.put({ key: storageKey, value }))
      .then(() => resolve())
      .catch(reject);
  });
}

/** Removes one cached resource of the signed-in user. */
export async function deleteCachedResource(key: string): Promise<void> {
  const storageKey = scopedKey(key);

  if (!supportsIndexedDb()) {
    memoryCache.delete(storageKey);
    return;
  }

  await createTransactionPromise(CACHE_STORE, "readwrite", (store, resolve, reject) => {
    requestToPromise(store.delete(storageKey))
      .then(() => resolve())
      .catch(reject);
  });
}

/** Lists the keys of the signed-in user's cached resources that start with `prefix` (without the user scope). */
export async function listCachedResourceKeys(prefix: string): Promise<string[]> {
  const scope = scopedKey("");
  const scopedPrefix = scopedKey(prefix);
  const unscope = (keys: string[]) =>
    keys.filter((key) => key.startsWith(scopedPrefix)).map((key) => key.slice(scope.length));

  if (!supportsIndexedDb()) {
    return unscope([...memoryCache.keys()]);
  }

  const database = await openDatabase();

  if (!database) {
    return [];
  }

  const transaction = database.transaction(CACHE_STORE, "readonly");
  const store = transaction.objectStore(CACHE_STORE);
  const keys = await requestToPromise(store.getAllKeys());

  return unscope(keys.filter((key): key is string => typeof key === "string"));
}

/** Removes every cached resource of every user. Queued mutations are kept. */
export async function clearCachedResources(): Promise<void> {
  memoryCache.clear();

  if (!supportsIndexedDb()) {
    return;
  }

  await createTransactionPromise(CACHE_STORE, "readwrite", (store, resolve, reject) => {
    requestToPromise(store.clear())
      .then(() => resolve())
      .catch(reject);
  });
}

export async function enqueueOfflineMutation(mutation: OfflineMutation): Promise<void> {
  const owned = withOwner(mutation);

  if (!supportsIndexedDb()) {
    memoryQueue.set(owned.id, owned);
    dispatchQueueChanged();
    return;
  }

  await createTransactionPromise(QUEUE_STORE, "readwrite", (store, resolve, reject) => {
    requestToPromise(store.put(owned))
      .then(() => {
        dispatchQueueChanged();
        resolve();
      })
      .catch(reject);
  });
}

/** Lists the queued mutations of the signed-in user, oldest first. */
export async function listOfflineMutations(): Promise<OfflineMutation[]> {
  if (!supportsIndexedDb()) {
    return [...memoryQueue.values()]
      .filter(belongsToCurrentUser)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  const database = await openDatabase();

  if (!database) {
    return [];
  }

  const transaction = database.transaction(QUEUE_STORE, "readonly");
  const store = transaction.objectStore(QUEUE_STORE);
  const entries = await requestToPromise<OfflineMutation[]>(store.getAll());

  return entries.filter(belongsToCurrentUser).sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

export async function removeOfflineMutation(id: string): Promise<void> {
  if (!supportsIndexedDb()) {
    memoryQueue.delete(id);
    dispatchQueueChanged();
    return;
  }

  await createTransactionPromise(QUEUE_STORE, "readwrite", (store, resolve, reject) => {
    requestToPromise(store.delete(id))
      .then(() => {
        dispatchQueueChanged();
        resolve();
      })
      .catch(reject);
  });
}

/**
 * Commit acceptance and carry temporary IDs forward atomically before another drain can read them.
 * Only the signed-in user's remaining mutations receive the mappings.
 */
export async function completeOfflineMutation(id: string, resolvedIds: Record<string, string>): Promise<void> {
  if (!supportsIndexedDb()) {
    memoryQueue.delete(id);
    for (const [key, mutation] of memoryQueue) {
      if (belongsToCurrentUser(mutation)) {
        memoryQueue.set(key, { ...mutation, resolvedIds: { ...mutation.resolvedIds, ...resolvedIds } });
      }
    }
  } else {
    const database = await openDatabase();
    if (!database) return;
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(QUEUE_STORE, "readwrite");
      const store = transaction.objectStore(QUEUE_STORE);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Failed to acknowledge queued change."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Queue acknowledgement aborted."));
      store.delete(id);
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const mutation = cursor.value as OfflineMutation;
        if (belongsToCurrentUser(mutation)) {
          cursor.update({ ...mutation, resolvedIds: { ...mutation.resolvedIds, ...resolvedIds } });
        }
        cursor.continue();
      };
    });
  }
  dispatchQueueChanged();
}

export async function resetOfflineStateForTests(): Promise<void> {
  memoryCache.clear();
  memoryQueue.clear();

  if (!supportsIndexedDb()) {
    return;
  }

  const database = await openDatabase();

  if (!database) {
    return;
  }

  await Promise.all([
    createTransactionPromise(CACHE_STORE, "readwrite", (store, resolve, reject) => {
      requestToPromise(store.clear())
        .then(() => resolve())
        .catch(reject);
    }),
    createTransactionPromise(QUEUE_STORE, "readwrite", (store, resolve, reject) => {
      requestToPromise(store.clear())
        .then(() => resolve())
        .catch(reject);
    })
  ]);
}
