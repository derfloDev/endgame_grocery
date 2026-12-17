import { describe, expect, it } from "vitest";
import { filterRecentlyUsedItems, getRecentlyUsedDisplayState, upsertRecentlyUsedItems } from "./recentlyUsedState";

describe("recentlyUsedState", () => {
  it("prepends a new item and caps the list at 20", () => {
    const currentItems = Array.from({ length: 20 }, (_, index) => ({
      text: `Item ${index + 1}`,
      icon: null,
      useCount: index + 1
    }));

    const nextItems = upsertRecentlyUsedItems(currentItems, { text: "Newest", icon: "IconSparkles" });

    expect(nextItems).toHaveLength(20);
    expect(nextItems[0]).toEqual({ text: "Newest", icon: "IconSparkles", useCount: 1 });
    expect(nextItems.at(-1)?.text).toBe("Item 19");
  });

  it("preserves details when prepending a new item", () => {
    const nextItems = upsertRecentlyUsedItems([], {
      text: "Tomatoes",
      icon: "IconSalad",
      details: "Cherry tomatoes"
    });

    expect(nextItems[0]).toEqual({
      text: "Tomatoes",
      icon: "IconSalad",
      details: "Cherry tomatoes",
      useCount: 1
    });
  });

  it("moves an existing item to the front and increments its use count", () => {
    const currentItems = [
      { text: "Bread", icon: "IconBread", useCount: 2 },
      { text: "Tomatoes", icon: "IconSalad", useCount: 7 },
      { text: "Milk", icon: "IconMilk", useCount: 1 }
    ];

    const nextItems = upsertRecentlyUsedItems(currentItems, { text: "Tomatoes", icon: "IconSalad" });

    expect(nextItems).toEqual([
      { text: "Tomatoes", icon: "IconSalad", useCount: 8 },
      { text: "Bread", icon: "IconBread", useCount: 2 },
      { text: "Milk", icon: "IconMilk", useCount: 1 }
    ]);
  });

  it("keeps the latest details when moving an existing item", () => {
    const currentItems = [
      { text: "Tomatoes", icon: "IconSalad", details: "Roma", useCount: 7 },
      { text: "Milk", icon: "IconMilk", useCount: 1 }
    ];

    const nextItems = upsertRecentlyUsedItems(currentItems, {
      text: "Tomatoes",
      icon: "IconSalad",
      details: "Cherry tomatoes"
    });

    expect(nextItems[0]).toEqual({
      text: "Tomatoes",
      icon: "IconSalad",
      details: "Cherry tomatoes",
      useCount: 8
    });
  });

  it("leaves details undefined when an item has no details", () => {
    const nextItems = upsertRecentlyUsedItems([], { text: "Bread", icon: "IconBread" });

    expect(nextItems[0]).toEqual({ text: "Bread", icon: "IconBread", useCount: 1 });
    expect(nextItems[0]).not.toHaveProperty("details");
  });

  it("filters out items that are currently open on the list", () => {
    const historyItems = [
      { text: "Bread", icon: "IconBread", useCount: 2 },
      { text: "Tomatoes", icon: "IconSalad", useCount: 7 }
    ];
    const entries = [
      { id: "entry-1", text: "Tomatoes", status: "open" as const },
      { id: "entry-2", text: "Milk", status: "done" as const }
    ];

    expect(filterRecentlyUsedItems(historyItems, entries)).toEqual([
      { text: "Bread", icon: "IconBread", useCount: 2 }
    ]);
  });

  it("surfaces changed done entries in recently used without duplicating history", () => {
    const displayState = getRecentlyUsedDisplayState(
      [
        { text: "Bread", icon: "IconBread", useCount: 2 },
        { text: "Tomatoes", icon: "IconSalad", useCount: 7 },
        { text: "Milk", icon: "IconMilk", useCount: 1 }
      ],
      [
        { text: "Milk", status: "open", icon: "IconMilk" },
        { text: "Bread", status: "done", icon: "IconBread", details: "Sourdough", is_changed: true }
      ],
      [{ text: "Milk", status: "open" }]
    );

    expect(displayState.changedDoneTexts.has("Bread")).toBe(true);
    expect(displayState.visibleRecentlyUsed).toEqual([
      { text: "Bread", icon: "IconBread", details: "Sourdough" },
      { text: "Tomatoes", icon: "IconSalad", useCount: 7 }
    ]);
  });

  it("keeps newly completed items in history order instead of entry creation order", () => {
    const history = [
      { text: "Cheese", icon: "IconCheese" },
      { text: "Milk", icon: "IconMilk" },
      { text: "Bread", icon: "IconBread" }
    ];
    const entries = [
      { text: "Milk", status: "done" as const, icon: "IconMilk", is_changed: true },
      { text: "Cheese", status: "done" as const, icon: "IconCheese", details: "Aged", is_changed: true }
    ];

    const displayState = getRecentlyUsedDisplayState(history, entries, []);

    expect(displayState.visibleRecentlyUsed).toEqual([
      { text: "Cheese", icon: "IconCheese", details: "Aged" },
      { text: "Milk", icon: "IconMilk" },
      { text: "Bread", icon: "IconBread" }
    ]);
    expect([...displayState.changedDoneTexts]).toEqual(["Milk", "Cheese"]);
    expect(history.map(({ text }) => text)).toEqual(["Cheese", "Milk", "Bread"]);
    expect(entries.map(({ text }) => text)).toEqual(["Milk", "Cheese"]);
  });

  it("surfaces changed items awaiting history ahead of known completed items", () => {
    const displayState = getRecentlyUsedDisplayState(
      [{ text: "Milk", icon: "IconMilk" }],
      [
        { text: "Milk", status: "done", icon: "IconMilk", is_changed: true },
        { text: "Cheese", status: "done", icon: "IconCheese", is_changed: true },
        { text: "Bread", status: "done", icon: "IconBread", is_changed: true }
      ],
      []
    );

    expect(displayState.visibleRecentlyUsed.map(({ text }) => text)).toEqual(["Cheese", "Bread", "Milk"]);
  });

  it("does not surface changed done entries when a matching entry is open", () => {
    const displayState = getRecentlyUsedDisplayState(
      [
        { text: "Bread", icon: "IconBread", useCount: 2 },
        { text: "Tomatoes", icon: "IconSalad", useCount: 7 }
      ],
      [
        { text: "Bread", status: "open", icon: "IconBread", is_changed: true },
        { text: "Bread", status: "done", icon: "IconBread", details: "Sourdough", is_changed: true }
      ],
      [{ text: "Bread", status: "open" }]
    );

    expect(displayState.changedDoneTexts.has("Bread")).toBe(false);
    expect(displayState.visibleRecentlyUsed).toEqual([
      { text: "Tomatoes", icon: "IconSalad", useCount: 7 }
    ]);
  });

  it("remembers the image of a completed entry so re-adding can copy it", () => {
    const nextItems = upsertRecentlyUsedItems([], { id: "entry-1", text: "Cream", icon: null, image_updated_at: "v1" });

    expect(nextItems[0]).toEqual({ text: "Cream", icon: null, useCount: 1, imageEntryId: "entry-1", imageUpdatedAt: "v1" });
  });

  it("drops an older image when the completed entry has none", () => {
    const nextItems = upsertRecentlyUsedItems(
      [{ text: "Cream", icon: null, useCount: 1, imageEntryId: "old", imageUpdatedAt: "v0" }],
      { id: "entry-2", text: "Cream", icon: null, image_updated_at: null }
    );

    expect(nextItems[0]).toEqual({ text: "Cream", icon: null, useCount: 2 });
  });

  it("shows the image of a just completed entry", () => {
    const { visibleRecentlyUsed } = getRecentlyUsedDisplayState(
      [],
      [{ id: "entry-1", text: "Cream", icon: null, status: "done", is_changed: true, image_updated_at: "v1" }],
      []
    );

    expect(visibleRecentlyUsed[0]).toEqual({ text: "Cream", icon: null, imageEntryId: "entry-1", imageUpdatedAt: "v1" });
  });
});
