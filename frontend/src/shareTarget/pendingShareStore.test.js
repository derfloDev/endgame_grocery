import process from "node:process";
import { describe, expect, it } from "vitest";
import { createPendingShareStore, PENDING_SHARE_MAX_AGE_MS } from "./pendingShareStore.js";

/** The parts of IndexedDB the store uses, kept in memory; requests succeed asynchronously. */
function createFakeIndexedDB() {
  const databases = new Map();

  function request(run) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    setTimeout(() => {
      req.result = run();
      req.onsuccess?.({ target: req });
    }, 0);
    return req;
  }

  const factory = {
    databases,
    /** Set to an Error to make every put/delete fail and abort its transaction. */
    failWrites: null,
    open(name) {
      const req = { result: undefined, onsuccess: null, onerror: null, onupgradeneeded: null };
      setTimeout(() => {
        const isNew = !databases.has(name);
        const stores = databases.get(name) ?? new Map();
        databases.set(name, stores);
        const db = {
          objectStoreNames: { contains: (store) => stores.has(store) },
          createObjectStore(store) { stores.set(store, new Map()); },
          transaction(store) {
            const records = stores.get(store);
            const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
            const write = (apply) => {
              if (!factory.failWrites) return request(() => { apply(); setTimeout(() => tx.oncomplete?.(), 0); });
              const failed = { result: undefined, error: factory.failWrites, onsuccess: null, onerror: null };
              setTimeout(() => {
                failed.onerror?.({ target: failed });
                tx.error = failed.error;
                tx.onabort?.();
              }, 0);
              return failed;
            };
            tx.objectStore = () => ({
              get: (key) => request(() => records.get(key)),
              put: (value, key) => write(() => records.set(key, value)),
              delete: (key) => write(() => records.delete(key))
            });
            return tx;
          },
          close() {}
        };
        req.result = db;
        if (isNew) req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      }, 0);
      return req;
    }
  };

  return factory;
}

const image = new Blob(["img"], { type: "image/jpeg" });

describe("pending share store", () => {
  it("saves the latest share in its own IndexedDB database and reads it back", async () => {
    const indexedDB = createFakeIndexedDB();
    const store = createPendingShareStore({ indexedDB, now: () => 1_000 });

    await store.savePendingShare({ image, title: "Cream", text: "the blue one", url: "" });

    expect(await store.readPendingShare()).toEqual({ image, title: "Cream", text: "the blue one", url: "", receivedAt: 1_000 });
    expect([...indexedDB.databases.get("endgame-grocery-share").get("pending").keys()]).toEqual(["latest"]);
  });

  it("replaces an older share with a newer one", async () => {
    const store = createPendingShareStore({ indexedDB: createFakeIndexedDB(), now: () => 1_000 });

    await store.savePendingShare({ image, title: "", text: "first", url: "" });
    await store.savePendingShare({ image: null, title: "", text: "second", url: "" });

    expect(await store.readPendingShare()).toMatchObject({ image: null, text: "second" });
  });

  it("treats a share older than a day as absent and deletes it", async () => {
    let now = 0;
    const indexedDB = createFakeIndexedDB();
    const store = createPendingShareStore({ indexedDB, now: () => now });
    await store.savePendingShare({ image, title: "", text: "", url: "" });

    now = PENDING_SHARE_MAX_AGE_MS - 1;
    expect(await store.readPendingShare()).not.toBeNull();

    now = PENDING_SHARE_MAX_AGE_MS + 1;
    expect(await store.readPendingShare()).toBeNull();
    expect(indexedDB.databases.get("endgame-grocery-share").get("pending").size).toBe(0);
  });

  it("clears the share", async () => {
    const store = createPendingShareStore({ indexedDB: createFakeIndexedDB() });
    await store.savePendingShare({ image, title: "", text: "", url: "" });

    await store.clearPendingShare();

    expect(await store.readPendingShare()).toBeNull();
  });

  it("reads nothing and clears quietly when there is no share yet", async () => {
    const store = createPendingShareStore({ indexedDB: createFakeIndexedDB() });

    await expect(store.clearPendingShare()).resolves.toBeUndefined();
    expect(await store.readPendingShare()).toBeNull();
  });

  it("works without IndexedDB, for tests and old browsers, by keeping the share in memory", async () => {
    const store = createPendingShareStore({ indexedDB: null, now: () => 5 });

    await store.savePendingShare({ image, title: "t", text: "", url: "" });
    expect(await store.readPendingShare()).toMatchObject({ title: "t", receivedAt: 5 });
    await store.clearPendingShare();
    expect(await store.readPendingShare()).toBeNull();
  });

  it("rejects once, without an unhandled rejection, when a write fails", async () => {
    const indexedDB = createFakeIndexedDB();
    const store = createPendingShareStore({ indexedDB });
    indexedDB.failWrites = new Error("quota");
    const unhandled = [];
    const listener = (reason) => unhandled.push(reason);
    process.on("unhandledRejection", listener);

    await expect(store.savePendingShare({ image, title: "", text: "", url: "" })).rejects.toThrow("quota");
    await new Promise((resolve) => setTimeout(resolve, 20));

    process.off("unhandledRejection", listener);
    expect(unhandled).toEqual([]);
  });
});
