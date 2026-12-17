import { useSyncExternalStore } from "react";
import { getReachability, subscribe } from "../api/connectivity";

function subscribeToConnectivity(listener: () => void): () => void {
  const unsubscribe = subscribe(listener);
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);

  return () => {
    unsubscribe();
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

function isOfflineNow(): boolean {
  return (typeof navigator !== "undefined" && navigator.onLine === false) || getReachability() === "offline";
}

/**
 * True while the device has no connection: the browser says so, or the last reachability probe
 * failed. A sign-in gate in front of the server is not offline: requests then fail with their own
 * error instead. Works without the offline queue provider, so sheets can use it anywhere.
 */
export function useIsOffline(): boolean {
  return useSyncExternalStore(subscribeToConnectivity, isOfflineNow, () => false);
}
