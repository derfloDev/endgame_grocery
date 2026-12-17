import { useEffect, useState } from "react";
import { fetchEntryImage } from "../api/entryImages";
import { useAuth } from "../context/AuthContext";

export interface EntryImageState {
  /** Object URL of the loaded photo; `null` until it is ready. */
  url: string | null;
  status: "idle" | "loading" | "ready" | "error";
}

const IDLE: EntryImageState = { url: null, status: "idle" };

/**
 * Loads the photo of an entry (from the offline cache when the version matches) and exposes it as
 * an object URL for `<img src>`. The API needs the bearer token, so a plain image URL cannot be
 * used. A new `version` (the entry's `image_updated_at`) loads the new photo; the previous URL is
 * revoked on every change and on unmount. Without a version nothing is loaded.
 */
export function useEntryImage(listId: string, entryId: string, version: string | null | undefined): EntryImageState {
  const { token } = useAuth();
  const [state, setState] = useState<EntryImageState>(version ? { url: null, status: "loading" } : IDLE);

  useEffect(() => {
    if (!version || !listId || !entryId) {
      setState(IDLE);
      return;
    }

    let isActive = true;
    let objectUrl: string | null = null;
    setState((current) => (current.status === "loading" && !current.url ? current : { url: null, status: "loading" }));

    fetchEntryImage(listId, entryId, version, token).then(
      (blob) => {
        if (!isActive) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ url: objectUrl, status: "ready" });
      },
      () => {
        if (isActive) setState({ url: null, status: "error" });
      }
    );

    return () => {
      isActive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [entryId, listId, token, version]);

  return state;
}
