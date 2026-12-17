import { existsSync } from "node:fs";
import path from "node:path";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import BottomSheet from "./BottomSheet/BottomSheet";
import EmptyState from "./EmptyState/EmptyState";
import ErrorState from "./ErrorState/ErrorState";
import FAB from "./FAB/FAB";
import Icon from "./Icon/Icon";
import LoadingState from "./LoadingState/LoadingState";
import TopBar from "./TopBar/TopBar";

const uiDir = import.meta.dirname;

/** The phone's Back button: the browser drops the topmost sheet entry and fires popstate. */
function pressPhoneBack(): void {
  const state = (window.history.state as { egSheets?: string[] } | null) ?? {};
  const previous = { ...state, egSheets: (state.egSheets ?? []).slice(0, -1) };
  window.history.replaceState(previous, "");
  window.dispatchEvent(new PopStateEvent("popstate", { state: previous }));
}

describe("shared Endgame UI components", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders all shared UI components without errors", () => {
    render(
      <MemoryRouter
        future={{
          v7_relativeSplatPath: true,
          v7_startTransition: true
        }}
        initialEntries={["/lists/list-1"]}
      >
        <Icon name="sparkles" />
        <TopBar title="Weekly groceries" subtitle="4 open" onBack={() => {}} actions={[{ icon: "share", onClick: () => {} }]} />
        <FAB onClick={() => {}} />
        <EmptyState title="No lists yet" body="Create your first mission." action="Create" onAction={() => {}} />
        <LoadingState rows={3} />
        <ErrorState onRetry={() => {}} />
        <BottomSheet open title="New List" onClose={() => {}}>
          <p>Sheet content</p>
        </BottomSheet>
      </MemoryRouter>
    );

    expect(screen.getByText("Weekly groceries")).toBeTruthy();
    expect(screen.getByText("No lists yet")).toBeTruthy();
    expect(screen.getByText("Mission Failed")).toBeTruthy();
    expect(screen.getByText("New List")).toBeTruthy();
    expect(screen.getByText("Sheet content")).toBeTruthy();
    expect(screen.getByLabelText("Loading")).toBeTruthy();
  });

  it("closes the bottom sheet from the backdrop and does not render when closed", async () => {
    const onClose = vi.fn();

    const { rerender } = render(
      <BottomSheet open title="Add Item" onClose={onClose}>
        <p>Milk</p>
      </BottomSheet>
    );

    await userEvent.click(screen.getByLabelText("Close sheet"));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <BottomSheet open={false} title="Add Item" onClose={onClose}>
        <p>Milk</p>
      </BottomSheet>
    );

    expect(screen.queryByText("Add Item")).toBeNull();
  });

  it("renders key and refresh icons without falling back to the unknown icon circle", () => {
    const { container } = render(
      <>
        <Icon name="key" />
        <Icon name="refreshCw" />
      </>
    );

    expect(container.querySelectorAll("svg").length).toBe(2);
    expect(container.querySelectorAll("path, polyline").length).toBeGreaterThanOrEqual(6);
  });

  it("applies custom and browser-open classes to the bottom sheet container", () => {
    render(
      <BottomSheet browserOpen className="custom-sheet" open title="Add Item" onClose={() => {}}>
        <p>Milk</p>
      </BottomSheet>
    );

    const className = screen.getByRole("dialog", { name: "Add Item" }).className;

    expect(className).toContain("custom-sheet");
    expect(className.split(" ").length).toBeGreaterThanOrEqual(3);
  });

  it("shows a leading control and a subtitle beside the title when given", () => {
    render(
      <BottomSheet leading={<button type="button">Back</button>} open subtitle="for “Milk”" title="Choose icon" onClose={() => {}}>
        <p>Icons</p>
      </BottomSheet>
    );

    const dialog = screen.getByRole("dialog", { name: "Choose icon" });
    const back = screen.getByRole("button", { name: "Back" });
    const title = screen.getByText("Choose icon");
    expect(dialog.contains(back)).toBe(true);
    expect(back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("for “Milk”")).toBeTruthy();
  });

  it("closes on the phone's Back button instead of leaving the page", () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open title="Add Item" onClose={onClose}>
        <p>Form</p>
      </BottomSheet>
    );

    act(() => pressPhoneBack());

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps UI primitives in their component folders", () => {
    const componentFiles = [
      "BottomSheet/BottomSheet.tsx",
      "EmptyState/EmptyState.tsx",
      "ErrorState/ErrorState.tsx",
      "FAB/FAB.tsx",
      "Icon/Icon.tsx",
      "LoadingState/LoadingState.tsx",
      "TopBar/TopBar.tsx"
    ];

    for (const fileName of componentFiles) {
      expect(existsSync(path.resolve(uiDir, fileName))).toBe(true);
    }
  });
});
