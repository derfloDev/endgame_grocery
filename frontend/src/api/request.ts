import { abortable, createTimeoutSignal, REQUEST_TIMEOUT_MS } from "./connectionTimings";
import { probeReachability, reportRequestOutcome } from "./connectivity";
import { detectEdgeGate, EdgeGateError } from "./edgeGate";

export function isNetworkError(error: unknown): boolean {
  // Gates share caching/queueing semantics with a network failure, but report their own state.
  return error instanceof EdgeGateError || error instanceof TypeError ||
    (error instanceof Error && error.message === "Failed to fetch") ||
    (error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError"));
}

/** Reads the body of a response within the request deadline. */
export type ResponseReader<T> = (response: Response, signal: AbortSignal) => Promise<T>;

/**
 * The shared request core: bounds both headers and body reads, relays drain cancellation to the
 * actual fetch, detects edge gates and reports the outcome to the connectivity state. `read`
 * turns the response into data (JSON, a Blob, ...) while the deadline still applies.
 */
export async function requestWith<T>(
  url: string,
  init: RequestInit,
  read: ResponseReader<T>,
  timeoutMs = REQUEST_TIMEOUT_MS,
  parentSignal?: AbortSignal
): Promise<{ response: Response; data: T }> {
  const deadline = createTimeoutSignal(timeoutMs);
  parentSignal?.addEventListener("abort", deadline.abort, { once: true });
  try {
    if (parentSignal?.aborted) deadline.abort();
    deadline.signal.throwIfAborted();
    const response = await abortable(fetch(url, { ...init, redirect: "manual", signal: deadline.signal }), deadline.signal);
    const gate = detectEdgeGate(response);
    if (gate) {
      reportRequestOutcome("gated", gate, new URL(url, window.location.origin).pathname);
      throw new EdgeGateError(gate);
    }
    reportRequestOutcome("ok");
    const data = await read(response, deadline.signal);
    return { response, data };
  } catch (error) {
    if (isNetworkError(error) && !(error instanceof EdgeGateError)) {
      reportRequestOutcome("network-error");
      // A failed real request is useful evidence to refresh the shared offline state,
      // including when there is no queued write waiting for the queue provider. A deadline
      // abort is also evidence, but a parent cancellation from unmount or drain abort is not.
      const ownDeadlineExpired = deadline.signal.aborted && !parentSignal?.aborted;
      if (ownDeadlineExpired || error instanceof TypeError || (error instanceof Error && error.message === "Failed to fetch")) {
        void probeReachability();
      }
    }
    throw error;
  } finally {
    deadline.cancel();
    parentSignal?.removeEventListener("abort", deadline.abort);
  }
}

/** Reads a JSON body; an empty 204 is `null` and a body that is not JSON is `{}`. */
export function readJsonBody(response: Response, signal: AbortSignal): Promise<unknown> {
  if (response.status === 204) return Promise.resolve(null);
  return abortable(response.json().catch((error: unknown) => {
    if (isNetworkError(error)) throw error;
    return {};
  }), signal);
}

/** Bound both headers and body reads, and relay drain cancellation to the actual fetch. */
export async function requestJson<T = unknown>(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
  parentSignal?: AbortSignal
): Promise<{ response: Response; data: T }> {
  const { response, data } = await requestWith(url, init, readJsonBody, timeoutMs, parentSignal);
  return { response, data: data as T };
}
