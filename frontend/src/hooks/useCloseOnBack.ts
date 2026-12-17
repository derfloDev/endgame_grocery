import { useEffect, useRef } from "react";

/**
 * Lets the phone's Back button (and the browser's) close an open sheet instead of leaving the page.
 *
 * Every open sheet pushes its own history entry on the same URL. The entry keeps the router's state
 * (`usr`, `key`, `idx`) and adds the sheet's token to `egSheets`, the stack of sheets open at that
 * entry; react-router sees the same location, so pages do not reload. Back restores an entry without
 * the token, and the popstate listener closes every open sheet that is no longer in the stack: the
 * topmost one for a single Back press. A sheet closed another way (Cancel, the backdrop, saving)
 * removes its entry again with `history.go(-n)`, so the next Back leaves the page as expected.
 * Back also skips entries of sheets that closed while another sheet stayed on top of them.
 * That cleanup waits a task and only goes back over entries of sheets that are closed, so it never
 * undoes a navigation the app made while closing the sheet (such a navigation starts a new entry
 * without sheet state).
 */

const STATE_KEY = "egSheets";
const openSheets = new Map<string, () => void>();
let nextToken = 0;
let isListening = false;
let isCleanupScheduled = false;

function readStack(): string[] {
  const state = window.history.state as Record<string, unknown> | null;
  const stack = state?.[STATE_KEY];

  return Array.isArray(stack) ? stack.filter((token): token is string => typeof token === "string") : [];
}

function scheduleCleanup(): void {
  if (!isCleanupScheduled) {
    isCleanupScheduled = true;
    window.setTimeout(removeClosedEntries, 0);
  }
}

function handlePopState(): void {
  const stack = new Set(readStack());

  // Topmost first, so a stacked sheet closes before the sheet it was opened from.
  for (const [token, close] of [...openSheets].reverse()) {
    if (!stack.has(token)) {
      openSheets.delete(token);
      close();
    }
  }

  // Back can land on an entry of a sheet that is already closed (the image viewer hands over to
  // the edit sheet, for example); skip it, so no Back press seems to do nothing.
  scheduleCleanup();
}

function removeClosedEntries(): void {
  isCleanupScheduled = false;

  // The page (or a test environment) may be gone by the time the timer fires.
  if (typeof window === "undefined") {
    return;
  }

  const stack = readStack();
  let closedOnTop = 0;

  while (closedOnTop < stack.length && !openSheets.has(stack[stack.length - 1 - closedOnTop])) {
    closedOnTop += 1;
  }

  if (closedOnTop > 0) {
    window.history.go(-closedOnTop);
  }
}

function registerSheet(close: () => void): string {
  if (!isListening) {
    window.addEventListener("popstate", handlePopState);
    isListening = true;
  }

  nextToken += 1;
  const token = `sheet-${nextToken}`;
  const state = (window.history.state as Record<string, unknown> | null) ?? {};

  openSheets.set(token, close);
  window.history.pushState({ ...state, [STATE_KEY]: [...readStack(), token] }, "");
  return token;
}

function unregisterSheet(token: string): void {
  openSheets.delete(token);
  scheduleCleanup();
}

/** Closes the sheet with `onClose` when the user presses Back while `open` is true. */
export function useCloseOnBack(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) {
      return;
    }

    const token = registerSheet(() => onCloseRef.current());
    return () => unregisterSheet(token);
  }, [open]);
}
