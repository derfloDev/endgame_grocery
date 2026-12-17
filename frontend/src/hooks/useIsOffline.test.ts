import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { reportRequestOutcome, resetConnectivityForTests } from "../api/connectivity";
import { useIsOffline } from "./useIsOffline";

describe("useIsOffline", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetConnectivityForTests();
  });

  it("is false while nothing says the device is offline", () => {
    const { result } = renderHook(() => useIsOffline());

    expect(result.current).toBe(false);
  });

  it("follows the browser's online flag", () => {
    const { result } = renderHook(() => useIsOffline());

    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    act(() => { window.dispatchEvent(new Event("offline")); });
    expect(result.current).toBe(true);

    vi.stubGlobal("navigator", { ...navigator, onLine: true });
    act(() => { window.dispatchEvent(new Event("online")); });
    expect(result.current).toBe(false);
  });

  it("is false again once a request reached the server", () => {
    const { result } = renderHook(() => useIsOffline());

    act(() => { reportRequestOutcome("ok"); });

    expect(result.current).toBe(false);
  });

  it("does not treat a sign-in gate in front of the server as offline", () => {
    const { result } = renderHook(() => useIsOffline());

    act(() => { reportRequestOutcome("gated"); });

    expect(result.current).toBe(false);
  });
});
