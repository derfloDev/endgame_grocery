import { AuthExpiredError, createCacheKey } from "./client";
import { abortable } from "./connectionTimings";
import { ApiError } from "./errors";
import { deleteCachedResource, listCachedResourceKeys, readCachedResource, writeCachedResource } from "./offlineStore";
import { isNetworkError, readJsonBody, requestWith } from "./request";
import type { Entry } from "../types";

/** A photo as the offline cache keeps it; `version` is the entry's `image_updated_at`. */
interface CachedEntryImage {
  version: string;
  type: string;
  data: ArrayBuffer;
}

/**
 * Photos are up to 1 MiB, so on a slow mobile connection an upload or download can take far longer
 * than the 10 s deadline of ordinary API requests.
 */
export const IMAGE_TRANSFER_TIMEOUT_MS = 60_000;

/** A list full of photos must not open dozens of downloads at once. */
export const MAX_CONCURRENT_IMAGE_DOWNLOADS = 4;

interface ErrorBody {
  error?: string;
  code?: string;
}

/** Uploading or removing a photo needs a connection; these requests are never queued. */
export class EntryImageOfflineError extends Error {
  constructor() {
    super("Images can be added when you are online.");
    this.name = "EntryImageOfflineError";
  }
}

/** The entry was saved, but its photo was not (offline, upload failed, create was queued). */
export class EntryImageSaveError extends Error {
  constructor(cause?: unknown) {
    super("The image could not be saved.", { cause });
    this.name = "EntryImageSaveError";
  }
}

/** Cache key of the photo of one entry. */
export function createEntryImageCacheKey(listId: string, entryId: string): string {
  return createCacheKey("entryImage", `${listId}:${entryId}`);
}

function imageUrl(listId: string, entryId: string): string {
  return `/api/lists/${listId}/entries/${entryId}/image`;
}

function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** Same handling as `sendJsonRequest`: 401 signs out, other failures become an `ApiError`. */
function toRequestError(response: Response, body: ErrorBody | null, token: string): Error {
  if (response.status === 401 && token) {
    window.dispatchEvent(new Event("auth:expired"));
    return new AuthExpiredError();
  }

  // nginx answers bodies above its own limit with an HTML 413 page that carries no code.
  const code = body?.code ?? (response.status === 413 ? "request.too_large" : undefined);

  return new ApiError(body?.error ?? "Request failed.", response.status, code);
}

async function sendImageMutation(url: string, token: string, init: RequestInit): Promise<{ entry: Entry }> {
  if (isBrowserOffline()) {
    throw new EntryImageOfflineError();
  }

  const { response, data } = await requestWith(url, {
    ...init,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers }
  }, readJsonBody, IMAGE_TRANSFER_TIMEOUT_MS);

  if (!response.ok) {
    throw toRequestError(response, data as ErrorBody | null, token);
  }

  return data as { entry: Entry };
}

/** Stores `blob` (JPEG or WebP, at most 1 MiB) as the photo of an entry; replaces an older one. */
export function uploadEntryImage(listId: string, entryId: string, blob: Blob, token: string): Promise<{ entry: Entry }> {
  return sendImageMutation(imageUrl(listId, entryId), token, {
    method: "PUT",
    headers: { "Content-Type": blob.type },
    body: blob
  });
}

/** Removes the photo of an entry; succeeds when there was none. */
export function deleteEntryImage(listId: string, entryId: string, token: string): Promise<{ entry: Entry }> {
  return sendImageMutation(imageUrl(listId, entryId), token, { method: "DELETE" });
}

function toBlob(cached: CachedEntryImage): Blob {
  return new Blob([cached.data], { type: cached.type });
}

async function readCachedImage(key: string): Promise<CachedEntryImage | null> {
  try {
    const cached = (await readCachedResource(key)) as CachedEntryImage | null;
    return cached && cached.data ? cached : null;
  } catch {
    return null;
  }
}

let activeDownloads = 0;
const waitingDownloads: Array<() => void> = [];
const inFlightDownloads = new Map<string, Promise<Blob>>();

/** Runs `task` once fewer than `MAX_CONCURRENT_IMAGE_DOWNLOADS` downloads are running. */
async function withDownloadSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeDownloads >= MAX_CONCURRENT_IMAGE_DOWNLOADS) {
    await new Promise<void>((resolve) => waitingDownloads.push(resolve));
  } else {
    activeDownloads += 1;
  }

  try {
    return await task();
  } finally {
    // Hand the slot straight to the next waiting download, or free it.
    const next = waitingDownloads.shift();

    if (next) next();
    else activeDownloads -= 1;
  }
}

/**
 * Versions are the entry's `image_updated_at`, ISO timestamps that sort as text. A download that was
 * overtaken by a newer one must not put its older photo back into the cache.
 */
async function writeCachedImage(key: string, image: CachedEntryImage): Promise<void> {
  const current = await readCachedImage(key);

  if (current && current.version > image.version) {
    return;
  }

  await writeCachedResource(key, image);
}

/**
 * Loads the photo of an entry. A cached copy of the same `version` is served without a request;
 * otherwise it is downloaded and cached. Callers that ask for the same photo at the same time share
 * one download, and at most `MAX_CONCURRENT_IMAGE_DOWNLOADS` run at once. Without a connection, an
 * older cached copy is better than nothing and is served instead.
 */
export function fetchEntryImage(listId: string, entryId: string, version: string, token: string): Promise<Blob> {
  const key = createEntryImageCacheKey(listId, entryId);
  const flightKey = `${key}\u0000${version}`;
  const running = inFlightDownloads.get(flightKey);

  if (running) {
    return running;
  }

  const download = loadEntryImage(key, listId, entryId, version, token).finally(() => {
    inFlightDownloads.delete(flightKey);
  });
  inFlightDownloads.set(flightKey, download);
  return download;
}

async function loadEntryImage(key: string, listId: string, entryId: string, version: string, token: string): Promise<Blob> {
  const cached = await readCachedImage(key);

  if (cached?.version === version) {
    return toBlob(cached);
  }

  try {
    const { response, data } = await withDownloadSlot(() => requestWith(
      imageUrl(listId, entryId),
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      (reply, signal): Promise<Blob | ErrorBody | null> =>
        reply.ok ? abortable(reply.blob(), signal) : (readJsonBody(reply, signal) as Promise<ErrorBody | null>),
      IMAGE_TRANSFER_TIMEOUT_MS
    ));

    if (response.status === 304 && cached) {
      return toBlob(cached);
    }

    if (!response.ok) {
      if (response.status === 404) {
        await deleteCachedResource(key).catch(() => undefined);
      }

      throw toRequestError(response, data as ErrorBody | null, token);
    }

    const blob = data as Blob;
    const type = blob.type || response.headers.get("Content-Type") || "image/jpeg";
    const typedBlob = blob.type ? blob : new Blob([blob], { type });

    await writeCachedImage(key, { version, type, data: await typedBlob.arrayBuffer() }).catch(
      (error: unknown) => console.error("Failed to cache an entry image.", error)
    );

    return typedBlob;
  } catch (error) {
    if (cached && isNetworkError(error)) {
      return toBlob(cached);
    }

    throw error;
  }
}

/**
 * Forgets cached photos of a list whose entry is gone or has no photo any more. `entries` are all
 * entries of the list (open and done), as its entries request returns them.
 */
export async function pruneEntryImageCache(listId: string, entries: Entry[]): Promise<void> {
  const withImage = new Set(entries.filter((entry) => entry.image_updated_at).map((entry) => createEntryImageCacheKey(listId, entry.id)));
  const keys = await listCachedResourceKeys(createEntryImageCacheKey(listId, ""));

  await Promise.all(keys.filter((key) => !withImage.has(key)).map((key) => deleteCachedResource(key)));
}
