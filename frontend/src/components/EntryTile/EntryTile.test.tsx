import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../i18n";
import EntryTile from "./EntryTile";
import { useEntryImage } from "../../hooks/useEntryImage";

vi.mock("../../hooks/useEntryImage", () => ({ useEntryImage: vi.fn(() => ({ url: null, status: "idle" })) }));
const useEntryImageMock = vi.mocked(useEntryImage);

describe("EntryTile", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("renders the persisted icon when present", () => {
    render(<EntryTile entry={{ id: "entry-1", text: "Milk", status: "open", icon: "IconMilk" }} />);

    expect(screen.getByTestId("entry-tile-icon-entry-1").getAttribute("data-icon-name")).toBe("IconMilk");
  });

  it("renders the fallback cart icon when no persisted icon is set", () => {
    render(<EntryTile entry={{ id: "entry-2", text: "Bread", status: "open", icon: null }} />);

    expect(screen.getByTestId("entry-tile-icon-entry-2").getAttribute("data-icon-name")).toBe("IconShoppingCart");
  });

  it("renders a details line when details are present", () => {
    render(<EntryTile entry={{ id: "entry-2b", text: "Bread", status: "open", icon: null, details: "Whole grain" }} />);

    expect(screen.getByText("Whole grain").className).toContain("entry-tile-details");
  });

  it("omits the details line when details are absent", () => {
    render(<EntryTile entry={{ id: "entry-2c", text: "Bread", status: "open", icon: null }} />);

    expect(screen.queryByText("Whole grain")).toBeNull();
  });

  it("renders changed entry badges", () => {
    render(
      <EntryTile
        changeKind="edited"
        entry={{ id: "entry-2d", text: "Bread", status: "open", icon: null, is_changed: true }}
      />
    );

    expect(screen.getByText("Edited").className).toContain("entry-tile-change-badge");
  });

  it("positions changed badges inside the tile corner", () => {
    const cssSource = readFileSync(resolve(import.meta.dirname, "EntryTile.module.css"), "utf8");

    expect(cssSource).toMatch(/\.entry-tile\s*\{[^}]*overflow:\s*hidden;/s);
    expect(cssSource).toMatch(
      /\.entry-tile-change-badge\s*\{[^}]*top:\s*0;[^}]*right:\s*0;[^}]*border-radius:\s*0 calc\(var\(--radius-md\) - 1px\) 0 0;/s
    );
    expect(cssSource).not.toMatch(/transform:\s*translate\(50%,\s*-50%\);/);
  });

  it("calls onToggle on a short tap", async () => {
    const onToggle = vi.fn();
    render(<EntryTile entry={{ id: "entry-3", text: "Coffee", status: "open", icon: "IconMilk" }} onToggle={onToggle} />);

    fireEvent.click(screen.getByRole("button", { name: "Mark Coffee done" }));

    expect(onToggle).toHaveBeenCalledTimes(1);
    // Callbacks receive the entry id, so the parent can pass one stable handler to every tile.
    expect(onToggle).toHaveBeenCalledWith("entry-3");
  });

  it("is memoised so unchanged tiles are skipped when the list re-renders", () => {
    expect((EntryTile as unknown as { $$typeof: symbol }).$$typeof).toBe(Symbol.for("react.memo"));
  });

  it("accepts null details from the API", () => {
    render(<EntryTile entry={{ id: "entry-9", text: "Rice", status: "open", details: null }} />);

    expect(screen.getByText("Rice")).toBeTruthy();
  });

  it("calls onEdit after a 500 ms hold and does not call onToggle", async () => {
    const onEdit = vi.fn();
    const onToggle = vi.fn();
    render(
      <EntryTile
        entry={{ id: "entry-4", text: "Coffee", status: "open", icon: "IconMilk" }}
        onEdit={onEdit}
        onToggle={onToggle}
      />
    );

    const tile = screen.getByRole("button", { name: "Mark Coffee done" });
    fireEvent.mouseDown(tile);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    fireEvent.mouseUp(tile);
    fireEvent.click(tile);

    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledWith("entry-4");
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("adds entry-tile--pressing while held", () => {
    render(<EntryTile entry={{ id: "entry-5", text: "Coffee", status: "open", icon: "IconMilk" }} />);
    const tile = screen.getByRole("button", { name: "Mark Coffee done" });

    fireEvent.mouseDown(tile);
    expect(tile.className).toContain("entry-tile--pressing");

    fireEvent.mouseUp(tile);
    expect(tile.className).not.toContain("entry-tile--pressing");
  });

  describe("with an image", () => {
    const entry = { id: "entry-img", text: "Cream", status: "open" as const, icon: "IconMilk", image_updated_at: "v1" };

    it("keeps the DOM of an entry without an image unchanged", () => {
      const { container } = render(<EntryTile entry={{ id: "entry-plain", text: "Bread", status: "open" }} onViewImage={vi.fn()} />);

      expect(container.firstElementChild?.tagName).toBe("BUTTON");
      expect(screen.getAllByRole("button")).toHaveLength(1);
      expect(useEntryImageMock).not.toHaveBeenCalled();
    });

    it("shows the thumbnail beside the toggle button once the image is loaded", () => {
      useEntryImageMock.mockReturnValue({ url: "blob:thumb", status: "ready" });
      render(<EntryTile entry={entry} listId="list-1" onViewImage={vi.fn()} />);

      const thumbnail = screen.getByRole("button", { name: "View image of Cream" });
      expect(thumbnail.querySelector("img")?.getAttribute("src")).toBe("blob:thumb");
      expect(screen.getByTestId("entry-tile-entry-img").getAttribute("aria-label")).toBe("Mark Cream done");
      expect(useEntryImageMock).toHaveBeenCalledWith("list-1", "entry-img", "v1");
    });

    it("shows the icon while the image loads", () => {
      useEntryImageMock.mockReturnValue({ url: null, status: "loading" });
      render(<EntryTile entry={entry} listId="list-1" onViewImage={vi.fn()} />);

      expect(screen.getByRole("button", { name: "View image of Cream" }).querySelector("img")).toBeNull();
      expect(screen.getByTestId("entry-tile-icon-entry-img")).toBeTruthy();
    });

    it("opens the viewer from the thumbnail without toggling the entry", () => {
      useEntryImageMock.mockReturnValue({ url: "blob:thumb", status: "ready" });
      const onToggle = vi.fn();
      const onViewImage = vi.fn();
      render(<EntryTile entry={entry} listId="list-1" onToggle={onToggle} onViewImage={onViewImage} />);

      fireEvent.click(screen.getByRole("button", { name: "View image of Cream" }));

      expect(onViewImage).toHaveBeenCalledWith("entry-img");
      expect(onToggle).not.toHaveBeenCalled();
    });

    it("still toggles from the rest of the tile", () => {
      useEntryImageMock.mockReturnValue({ url: "blob:thumb", status: "ready" });
      const onToggle = vi.fn();
      render(<EntryTile entry={entry} listId="list-1" onToggle={onToggle} onViewImage={vi.fn()} />);

      fireEvent.click(screen.getByTestId("entry-tile-entry-img"));

      expect(onToggle).toHaveBeenCalledWith("entry-img");
    });
  });
});
