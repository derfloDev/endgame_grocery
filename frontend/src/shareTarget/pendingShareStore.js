// The image another app shared with the installed PWA, kept until the share page saved or
// discarded it. Plain JavaScript without app imports: the service worker (built separately by
// injectManifest from src/sw) writes it, and the app reads it after the redirect to /share,
// possibly only after a login in between.

const DATABASE_NAME = "endgame-grocery-share";
const STORE_NAME = "pending";
const SHARE_KEY = "latest";

/** A share older than this is treated as abandoned and deleted when it is read. */
export const PENDING_SHARE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * @typedef {object} SharedContent
 * @property {Blob | null} image The first shared image, or null when none came along.
 * @property {string} title
 * @property {string} text
 * @property {string} url
 */

/** @typedef {SharedContent & { receivedAt: number }} PendingShare */

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Creates a store on `indexedDB` (default: the global one). Without IndexedDB the share is kept in
 * memory, which only helps within one context, but keeps tests and unusual browsers working.
 *
 * @param {{ indexedDB?: IDBFactory | null, now?: () => number }} [options]
 */
export function createPendingShareStore(options = {}) {
  const now = options.now ?? (() => Date.now());
  /** @type {PendingShare | null} */
  let memoryShare = null;

  function getFactory() {
    if ("indexedDB" in options) return options.indexedDB ?? null;
    return typeof indexedDB === "undefined" ? null : indexedDB;
  }

  function openDatabase(factory) {
    return new Promise((resolve, reject) => {
      const request = factory.open(DATABASE_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function withStore(mode, run) {
    const db = await openDatabase(getFactory());

    try {
      const transaction = db.transaction(STORE_NAME, mode);
      const done = mode === "readonly"
        ? Promise.resolve()
        : new Promise((resolve, reject) => {
          transaction.oncomplete = () => resolve(undefined);
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
        });
      // Both settle when a write fails; awaiting them together leaves no rejection unobserved.
      const [result] = await Promise.all([requestToPromise(run(transaction.objectStore(STORE_NAME))), done]);
      return result;
    } finally {
      db.close();
    }
  }

  /**
   * Keeps `share` as the one pending share, replacing an older one.
   * @param {SharedContent} share
   * @returns {Promise<void>}
   */
  async function savePendingShare(share) {
    /** @type {PendingShare} */
    const value = { image: share.image ?? null, title: share.title ?? "", text: share.text ?? "", url: share.url ?? "", receivedAt: now() };

    if (!getFactory()) {
      memoryShare = value;
      return;
    }

    await withStore("readwrite", (store) => store.put(value, SHARE_KEY));
  }

  /**
   * Removes the pending share; succeeds when there is none.
   * @returns {Promise<void>}
   */
  async function clearPendingShare() {
    if (!getFactory()) {
      memoryShare = null;
      return;
    }

    await withStore("readwrite", (store) => store.delete(SHARE_KEY));
  }

  /**
   * The pending share, or null when there is none or it is older than a day (it is then deleted).
   * @returns {Promise<PendingShare | null>}
   */
  async function readPendingShare() {
    const share = getFactory() ? await withStore("readonly", (store) => store.get(SHARE_KEY)) : memoryShare;

    if (!share) return null;

    if (now() - share.receivedAt > PENDING_SHARE_MAX_AGE_MS) {
      await clearPendingShare();
      return null;
    }

    return share;
  }

  return { savePendingShare, readPendingShare, clearPendingShare };
}

const defaultStore = createPendingShareStore();

/** Keeps the shared content as the one pending share (see {@link createPendingShareStore}). */
export const savePendingShare = defaultStore.savePendingShare;
/** The pending share, or null when there is none or it expired. */
export const readPendingShare = defaultStore.readPendingShare;
/** Forgets the pending share, e.g. after it was saved, on cancel, and on logout. */
export const clearPendingShare = defaultStore.clearPendingShare;
