import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import RecentlyUsedSection from "./RecentlyUsedSection";
import { useEntryImage } from "../../hooks/useEntryImage";

vi.mock("../../hooks/useEntryImage", () => ({ useEntryImage: vi.fn(() => ({ url: null, status: "idle" })) }));
const useEntryImageMock = vi.mocked(useEntryImage);

describe("RecentlyUsedSection", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders the item count, triggers add actions, and exposes dismiss controls", async () => {
    const onAdd = vi.fn();
    const onDismiss = vi.fn();

    render(
      <RecentlyUsedSection
        items={[
          { text: "Tomatoes", icon: "IconSalad", details: "Cherry tomatoes" },
          { text: "Bread", icon: "IconBread" }
        ]}
        onAdd={onAdd}
        onDismiss={onDismiss}
      />
    );

    const section = screen.getByRole("region", { name: "Recently Used" });
    expect(within(section).getByText("RECENTLY USED")).toBeTruthy();
    expect(within(section).getByText("2")).toBeTruthy();
    expect(screen.getByTestId("recently-used-grid")).toBeTruthy();
    expect(screen.getAllByTestId("recently-used-cell")).toHaveLength(2);

    await userEvent.click(within(section).getByRole("button", { name: "Tomatoes" }));
    expect(onAdd).toHaveBeenCalledWith("Tomatoes", "IconSalad", "Cherry tomatoes");
    expect(onAdd).toHaveBeenCalledTimes(1);

    await userEvent.click(within(section).getByRole("button", { name: "Dismiss Bread" }));
    expect(onDismiss).toHaveBeenCalledWith("Bread");
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders the fallback icon when an item has no saved icon", () => {
    render(<RecentlyUsedSection items={[{ text: "Bread", icon: null }]} onAdd={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Bread" })).toBeTruthy();
    const icon = screen.getByRole("button", { name: "Bread" }).querySelector("[data-icon-name]");
    expect(icon).toBeTruthy();
    expect(icon?.getAttribute("data-icon-name")).toBe("IconShoppingCart");
  });

  it("renders changed done badges inside recently used chips", () => {
    render(
      <RecentlyUsedSection
        changedDoneTexts={new Set(["Bread"])}
        items={[{ text: "Bread", icon: "IconBread" }]}
        onAdd={vi.fn()}
      />
    );

    const chip = screen.getByRole("button", { name: "Bread" });
    expect(within(chip).getByText("Done").className).toContain("recently-used-change-badge");
  });

  it("hides dismiss controls while changed done badges are visible", () => {
    render(
      <RecentlyUsedSection
        changedDoneTexts={new Set(["Bread"])}
        items={[{ text: "Bread", icon: "IconBread" }]}
        onAdd={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.queryByRole("button", { name: "Dismiss Bread" })).toBeNull();
  });

  it("positions changed badges inside recently used chip corners", () => {
    const cssSource = readFileSync(resolve(import.meta.dirname, "RecentlyUsedSection.module.css"), "utf8");

    expect(cssSource).toMatch(/\.recently-used-chip\s*\{[^}]*position:\s*relative;[^}]*overflow:\s*hidden;/s);
    expect(cssSource).toMatch(
      /\.recently-used-change-badge\s*\{[^}]*top:\s*0;[^}]*right:\s*0;[^}]*border-radius:\s*0 calc\(var\(--radius-md\) - 1px\) 0 0;/s
    );
  });

  it("shows the thumbnail of an item with an image instead of its icon", () => {
    useEntryImageMock.mockReturnValue({ url: "blob:thumb", status: "ready" });
    render(
      <RecentlyUsedSection
        items={[{ text: "Cream", icon: "IconMilk", imageEntryId: "done-1", imageUpdatedAt: "v1" }]}
        listId="list-1"
        onAdd={vi.fn()}
      />
    );

    const chip = screen.getByRole("button", { name: "Cream" });
    expect(chip.querySelector("img")?.getAttribute("src")).toBe("blob:thumb");
    expect(chip.querySelector("[data-icon-name]")).toBeNull();
    expect(useEntryImageMock).toHaveBeenCalledWith("list-1", "done-1", "v1");
  });

  it("keeps the icon while the thumbnail loads", () => {
    useEntryImageMock.mockReturnValue({ url: null, status: "loading" });
    render(
      <RecentlyUsedSection
        items={[{ text: "Cream", icon: "IconMilk", imageEntryId: "done-1", imageUpdatedAt: "v1" }]}
        listId="list-1"
        onAdd={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: "Cream" }).querySelector("[data-icon-name]")).toBeTruthy();
  });

  it("gives the dismiss control a hit area of at least 32px (WCAG 2.5.8)", () => {
    const css = readFileSync(resolve(import.meta.dirname, "RecentlyUsedSection.module.css"), "utf8");
    const hitAreaRule = css.match(/\.recently-used-chip-dismiss::before\s*\{[^}]*\}/s)?.[0] ?? "";

    expect(css).toMatch(/\.recently-used-chip-dismiss\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px;/s);
    expect(hitAreaRule).toMatch(/inset:\s*-4px;/);
  });
});
