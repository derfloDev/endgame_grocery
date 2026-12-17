import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAuthSessionForTests, setAuthSession } from "./authSession";
import { createEntry } from "./entries";
import { listOfflineMutations, resetOfflineStateForTests } from "./offlineStore";

describe("createEntry", () => {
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

  it("sends the entry whose image is copied", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ entry: { id: "e1" } }), { status: 201 }));

    await createEntry("list-1", "jwt-1", { text: "Cream", icon: null, details: "", imageFromEntryId: "done-1" });

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ text: "Cream", icon: null, details: "", image_from_entry_id: "done-1" });
  });

  it("leaves the field out without a source entry", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ entry: { id: "e1" } }), { status: 201 }));

    await createEntry("list-1", "jwt-1", { text: "Milk", icon: null, details: "" });

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ text: "Milk", icon: null, details: "" });
  });

  it("keeps the source entry in a create that is queued offline", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(createEntry("list-1", "jwt-1", { text: "Cream", icon: null, details: "", imageFromEntryId: "done-1" }, { tempId: "temp-1" }))
      .resolves.toEqual({ queued: true });

    expect((await listOfflineMutations())[0].payload).toEqual({ text: "Cream", icon: null, details: "", image_from_entry_id: "done-1" });
  });
});
