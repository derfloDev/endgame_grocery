import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAuthSessionForTests, setAuthSession } from "./authSession";
import {
  createEntryImageCacheKey,
  deleteEntryImage,
  EntryImageOfflineError,
  fetchEntryImage,
  IMAGE_TRANSFER_TIMEOUT_MS,
  MAX_CONCURRENT_IMAGE_DOWNLOADS,
  pruneEntryImageCache,
  uploadEntryImage
} from "./entryImages";
import { ApiError } from "./errors";
import { listOfflineMutations, readCachedResource, resetOfflineStateForTests, writeCachedResource } from "./offlineStore";

const entry = { id: "entry-1", text: "Cream", status: "open", image_updated_at: "2026-12-01T10:00:00.000Z" };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function imageResponse(bytes: number[], type = "image/webp"): Response {
  return new Response(new Uint8Array(bytes), { status: 200, headers: { "Content-Type": type } });
}

/** jsdom's Blob has no `arrayBuffer()`; Node's (from `Response.blob()`) has. */
async function blobBytes(blob: Blob): Promise<number[]> {
  const buffer = typeof blob.arrayBuffer === "function"
    ? await blob.arrayBuffer()
    : await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(blob);
    });
  return [...new Uint8Array(buffer)];
}

describe("entry image API", () => {
  const fetchMock = vi.fn<typeof globalThis.fetch>();

  beforeEach(async () => {
    vi.stubGlobal("indexedDB", undefined);
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    setAuthSession("jwt-1", "user-1");
    await resetOfflineStateForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetAuthSessionForTests();
  });

  it("uploads the raw image with its type and the bearer token, and returns the entry", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ entry }));
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" });

    await expect(uploadEntryImage("list-1", "entry-1", blob, "jwt-1")).resolves.toEqual({ entry });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/lists/list-1/entries/entry-1/image");
    expect(init?.method).toBe("PUT");
    expect(init?.body).toBe(blob);
    expect(new Headers(init?.headers).get("Content-Type")).toBe("image/webp");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer jwt-1");
  });

  it("deletes the image and returns the entry", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ entry: { ...entry, image_updated_at: null } }));

    await expect(deleteEntryImage("list-1", "entry-1", "jwt-1")).resolves.toEqual({ entry: { ...entry, image_updated_at: null } });
    expect(fetchMock.mock.calls[0][1]?.method).toBe("DELETE");
  });

  it("never queues an upload or a delete when the network fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const blob = new Blob([new Uint8Array([1])], { type: "image/jpeg" });

    await expect(uploadEntryImage("list-1", "entry-1", blob, "jwt-1")).rejects.toThrow();
    await expect(deleteEntryImage("list-1", "entry-1", "jwt-1")).rejects.toThrow();
    expect(await listOfflineMutations()).toEqual([]);
  });

  it("fails fast without a request when the browser reports no connection", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    const blob = new Blob([new Uint8Array([1])], { type: "image/jpeg" });

    await expect(uploadEntryImage("list-1", "entry-1", blob, "jwt-1")).rejects.toBeInstanceOf(EntryImageOfflineError);
    await expect(deleteEntryImage("list-1", "entry-1", "jwt-1")).rejects.toBeInstanceOf(EntryImageOfflineError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("turns server errors into ApiError with the code", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: "Only JPEG or WebP images can be saved.", code: "entry_image.unsupported_type" }, 415));
    const blob = new Blob([new Uint8Array([1])], { type: "image/jpeg" });

    const error = await uploadEntryImage("list-1", "entry-1", blob, "jwt-1").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 415, code: "entry_image.unsupported_type" });
  });

  it("keeps a proxy's non-JSON 413 page as a request.too_large error", async () => {
    fetchMock.mockResolvedValue(new Response("<html>413</html>", { status: 413, headers: { "Content-Type": "text/html" } }));
    const blob = new Blob([new Uint8Array([1])], { type: "image/jpeg" });

    await expect(uploadEntryImage("list-1", "entry-1", blob, "jwt-1")).rejects.toMatchObject({ status: 413, code: "request.too_large" });
  });

  it("dispatches auth:expired on 401", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: "Unauthorized" }, 401));
    const listener = vi.fn();
    window.addEventListener("auth:expired", listener);

    await expect(deleteEntryImage("list-1", "entry-1", "jwt-1")).rejects.toThrow();
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener("auth:expired", listener);
  });

  it("downloads an image and caches it under its version", async () => {
    fetchMock.mockResolvedValue(imageResponse([9, 8, 7]));

    const blob = await fetchEntryImage("list-1", "entry-1", "v1", "jwt-1");

    expect(await blobBytes(blob)).toEqual([9, 8, 7]);
    expect(blob.type).toBe("image/webp");
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get("Authorization")).toBe("Bearer jwt-1");
    const cached = (await readCachedResource(createEntryImageCacheKey("list-1", "entry-1"))) as { version: string; type: string };
    expect(cached).toMatchObject({ version: "v1", type: "image/webp" });
  });

  it("serves a cached image of the same version without a request", async () => {
    await writeCachedResource(createEntryImageCacheKey("list-1", "entry-1"), {
      version: "v1",
      type: "image/jpeg",
      data: new Uint8Array([4, 5]).buffer
    });

    const blob = await fetchEntryImage("list-1", "entry-1", "v1", "jwt-1");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await blobBytes(blob)).toEqual([4, 5]);
    expect(blob.type).toBe("image/jpeg");
  });

  it("refetches when the version changed", async () => {
    await writeCachedResource(createEntryImageCacheKey("list-1", "entry-1"), { version: "v1", type: "image/jpeg", data: new Uint8Array([4]).buffer });
    fetchMock.mockResolvedValue(imageResponse([6]));

    expect(await blobBytes(await fetchEntryImage("list-1", "entry-1", "v2", "jwt-1"))).toEqual([6]);
    expect(await readCachedResource(createEntryImageCacheKey("list-1", "entry-1"))).toMatchObject({ version: "v2" });
  });

  it("uses the cached bytes when the server answers 304", async () => {
    await writeCachedResource(createEntryImageCacheKey("list-1", "entry-1"), { version: "v1", type: "image/jpeg", data: new Uint8Array([4]).buffer });
    fetchMock.mockResolvedValue(new Response(null, { status: 304 }));

    expect(await blobBytes(await fetchEntryImage("list-1", "entry-1", "v2", "jwt-1"))).toEqual([4]);
  });

  it("falls back to an older cached image when offline", async () => {
    await writeCachedResource(createEntryImageCacheKey("list-1", "entry-1"), { version: "v1", type: "image/jpeg", data: new Uint8Array([4]).buffer });
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await blobBytes(await fetchEntryImage("list-1", "entry-1", "v2", "jwt-1"))).toEqual([4]);
  });

  it("forgets the cached image when the server has none", async () => {
    await writeCachedResource(createEntryImageCacheKey("list-1", "entry-1"), { version: "v1", type: "image/jpeg", data: new Uint8Array([4]).buffer });
    fetchMock.mockResolvedValue(jsonResponse({ error: "This item has no image.", code: "entry_image.not_found" }, 404));

    await expect(fetchEntryImage("list-1", "entry-1", "v2", "jwt-1")).rejects.toMatchObject({ status: 404 });
    expect(await readCachedResource(createEntryImageCacheKey("list-1", "entry-1"))).toBeNull();
  });

  it("prunes cached images of entries that are gone or have no image any more", async () => {
    const data = new Uint8Array([1]).buffer;
    await writeCachedResource(createEntryImageCacheKey("list-1", "keep"), { version: "v1", type: "image/jpeg", data });
    await writeCachedResource(createEntryImageCacheKey("list-1", "gone"), { version: "v1", type: "image/jpeg", data });
    await writeCachedResource(createEntryImageCacheKey("list-1", "removed"), { version: "v1", type: "image/jpeg", data });
    await writeCachedResource(createEntryImageCacheKey("list-2", "other"), { version: "v1", type: "image/jpeg", data });

    await pruneEntryImageCache("list-1", [
      { id: "keep", text: "a", status: "done", image_updated_at: "v1" },
      { id: "removed", text: "b", status: "open", image_updated_at: null }
    ]);

    expect(await readCachedResource(createEntryImageCacheKey("list-1", "keep"))).not.toBeNull();
    expect(await readCachedResource(createEntryImageCacheKey("list-1", "gone"))).toBeNull();
    expect(await readCachedResource(createEntryImageCacheKey("list-1", "removed"))).toBeNull();
    expect(await readCachedResource(createEntryImageCacheKey("list-2", "other"))).not.toBeNull();
  });

  describe("slow connections and many photos", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    /** A fetch that answers after `delayMs` and honours its abort signal, like a slow upload. */
    function slowFetch(delayMs: number, makeResponse: () => Response): typeof globalThis.fetch {
      return (_url, init) => new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(() => resolve(makeResponse()), delayMs);
        init?.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    }

    it("gives an upload more time than an ordinary request", async () => {
      vi.useFakeTimers();
      fetchMock.mockImplementation(slowFetch(15_000, () => jsonResponse({ entry })));
      const upload = uploadEntryImage("list-1", "entry-1", new Blob([new Uint8Array([1])], { type: "image/webp" }), "jwt-1");

      await vi.advanceTimersByTimeAsync(15_000);

      await expect(upload).resolves.toEqual({ entry });
      expect(IMAGE_TRANSFER_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000);
    });

    it("gives a download more time than an ordinary request", async () => {
      vi.useFakeTimers();
      fetchMock.mockImplementation(slowFetch(15_000, () => imageResponse([3])));
      const download = fetchEntryImage("list-1", "entry-1", "v1", "jwt-1");

      await vi.advanceTimersByTimeAsync(15_000);

      expect(await blobBytes(await download)).toEqual([3]);
    });

    it("downloads at most a few photos at the same time", async () => {
      const pending: Array<() => void> = [];
      fetchMock.mockImplementation(() => new Promise<Response>((resolve) => { pending.push(() => resolve(imageResponse([1]))); }));

      const downloads = Array.from({ length: MAX_CONCURRENT_IMAGE_DOWNLOADS + 2 }, (_, index) =>
        fetchEntryImage("list-1", `entry-${index}`, "v1", "jwt-1"));
      await vi.waitFor(() => { expect(fetchMock).toHaveBeenCalledTimes(MAX_CONCURRENT_IMAGE_DOWNLOADS); });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(fetchMock).toHaveBeenCalledTimes(MAX_CONCURRENT_IMAGE_DOWNLOADS);

      while (pending.length > 0 || fetchMock.mock.calls.length < downloads.length) {
        pending.shift()?.();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      await Promise.all(downloads);
      expect(fetchMock).toHaveBeenCalledTimes(MAX_CONCURRENT_IMAGE_DOWNLOADS + 2);
    });

    it("shares one download between callers that want the same photo", async () => {
      fetchMock.mockImplementation(async () => imageResponse([5]));

      const [first, second] = await Promise.all([
        fetchEntryImage("list-1", "entry-1", "v1", "jwt-1"),
        fetchEntryImage("list-1", "entry-1", "v1", "jwt-1")
      ]);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(await blobBytes(first)).toEqual([5]);
      expect(await blobBytes(second)).toEqual([5]);
    });

    it("does not replace a newer cached photo with an older download", async () => {
      const key = createEntryImageCacheKey("list-1", "entry-1");
      let finishOld!: () => void;
      fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { finishOld = () => resolve(imageResponse([1])); }));
      fetchMock.mockImplementationOnce(async () => imageResponse([2]));

      const older = fetchEntryImage("list-1", "entry-1", "2026-12-01T10:00:00.000Z", "jwt-1");
      await vi.waitFor(() => { expect(fetchMock).toHaveBeenCalledTimes(1); });
      await fetchEntryImage("list-1", "entry-1", "2026-12-02T10:00:00.000Z", "jwt-1");
      finishOld();
      await older;

      expect(await readCachedResource(key)).toMatchObject({ version: "2026-12-02T10:00:00.000Z" });
    });
  });
});
