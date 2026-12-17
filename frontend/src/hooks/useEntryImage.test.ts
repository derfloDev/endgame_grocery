import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchEntryImage } from "../api/entryImages";
import { useEntryImage } from "./useEntryImage";

vi.mock("../api/entryImages", () => ({ fetchEntryImage: vi.fn() }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ token: "jwt-1" }) }));

const fetchEntryImageMock = vi.mocked(fetchEntryImage);

describe("useEntryImage", () => {
  let counter = 0;
  const createObjectURL = vi.fn(() => `blob:url-${++counter}`);
  const revokeObjectURL = vi.fn();

  beforeEach(() => {
    counter = 0;
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
    fetchEntryImageMock.mockReset();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stays idle without a version", () => {
    const { result } = renderHook(() => useEntryImage("list-1", "entry-1", null));

    expect(result.current).toEqual({ url: null, status: "idle" });
    expect(fetchEntryImageMock).not.toHaveBeenCalled();
  });

  it("loads the image and exposes an object URL", async () => {
    fetchEntryImageMock.mockResolvedValue(new Blob(["x"], { type: "image/webp" }));

    const { result } = renderHook(() => useEntryImage("list-1", "entry-1", "v1"));

    expect(result.current.status).toBe("loading");
    await waitFor(() => { expect(result.current).toEqual({ url: "blob:url-1", status: "ready" }); });
    expect(fetchEntryImageMock).toHaveBeenCalledWith("list-1", "entry-1", "v1", "jwt-1");
  });

  it("refetches for a new version and revokes the previous URL", async () => {
    fetchEntryImageMock.mockResolvedValue(new Blob(["x"], { type: "image/webp" }));
    const { result, rerender } = renderHook(({ version }) => useEntryImage("list-1", "entry-1", version), {
      initialProps: { version: "v1" as string | null }
    });
    await waitFor(() => { expect(result.current.url).toBe("blob:url-1"); });

    rerender({ version: "v2" });

    await waitFor(() => { expect(result.current.url).toBe("blob:url-2"); });
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:url-1");
    expect(fetchEntryImageMock).toHaveBeenLastCalledWith("list-1", "entry-1", "v2", "jwt-1");
  });

  it("revokes the URL on unmount", async () => {
    fetchEntryImageMock.mockResolvedValue(new Blob(["x"], { type: "image/webp" }));
    const { result, unmount } = renderHook(() => useEntryImage("list-1", "entry-1", "v1"));
    await waitFor(() => { expect(result.current.url).toBe("blob:url-1"); });

    unmount();

    expect(revokeObjectURL).toHaveBeenCalledWith("blob:url-1");
  });

  it("reports an error when the image cannot be loaded", async () => {
    fetchEntryImageMock.mockRejectedValue(new Error("nope"));

    const { result } = renderHook(() => useEntryImage("list-1", "entry-1", "v1"));

    await waitFor(() => { expect(result.current).toEqual({ url: null, status: "error" }); });
  });

  it("never creates a URL for a load that finished after unmount", async () => {
    let resolveFetch!: (blob: Blob) => void;
    fetchEntryImageMock.mockReturnValue(new Promise((resolve) => { resolveFetch = resolve; }));
    const { unmount } = renderHook(() => useEntryImage("list-1", "entry-1", "v1"));

    unmount();
    resolveFetch(new Blob(["x"]));
    await Promise.resolve();

    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
