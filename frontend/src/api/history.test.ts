import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAuthSessionForTests, setAuthSession } from "./authSession";
import { fetchRecentlyUsed } from "./history";
import { resetOfflineStateForTests } from "./offlineStore";

describe("fetchRecentlyUsed", () => {
  beforeEach(async () => {
    vi.stubGlobal("indexedDB", undefined);
    setAuthSession("jwt-1", "user-1");
    await resetOfflineStateForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetAuthSessionForTests();
  });

  it("maps the image fields of history items", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      history: [
        { text: "Cream", icon: null, details: "Blue", image_entry_id: "done-1", image_updated_at: "v1" },
        { text: "Milk", icon: "IconMilk", image_entry_id: null, image_updated_at: null }
      ]
    }), { status: 200, headers: { "Content-Type": "application/json" } })));

    const result = await fetchRecentlyUsed("list-1", "jwt-1");

    expect(result.history).toEqual([
      { text: "Cream", icon: null, details: "Blue", imageEntryId: "done-1", imageUpdatedAt: "v1" },
      { text: "Milk", icon: "IconMilk" }
    ]);
  });
});
