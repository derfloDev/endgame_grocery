import { LISTS_CACHE_KEY, deleteList } from "../api/lists";
import { readCachedResource, writeCachedResource } from "../api/offlineStore";
import type { List } from "../types";

interface DeleteOwnListOptions {
  confirmMessage: string;
  listId: string;
  token: string;
  onError: (error: unknown) => void;
  onSuccess: () => void | Promise<void>;
}

/**
 * Deletes an own list after the user confirmed it. The list also leaves the cached overview, so a
 * delete that was queued offline does not keep showing the list there until the queue syncs.
 */
export async function deleteOwnList({
  confirmMessage,
  listId,
  token,
  onError,
  onSuccess
}: DeleteOwnListOptions): Promise<void> {
  if (!window.confirm(confirmMessage)) {
    return;
  }

  try {
    await deleteList(token, listId);

    const cached = (await readCachedResource(LISTS_CACHE_KEY).catch(() => null)) as { lists?: List[] } | null;

    if (Array.isArray(cached?.lists)) {
      await writeCachedResource(LISTS_CACHE_KEY, { lists: cached.lists.filter((list) => list.id !== listId) });
    }

    await onSuccess();
  } catch (error) {
    onError(error);
  }
}
