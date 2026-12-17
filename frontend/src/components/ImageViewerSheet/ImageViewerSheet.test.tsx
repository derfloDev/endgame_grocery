import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../i18n";
import { useEntryImage } from "../../hooks/useEntryImage";
import ImageViewerSheet from "./ImageViewerSheet";
import type { Entry } from "../../types";

vi.mock("../../hooks/useEntryImage", () => ({ useEntryImage: vi.fn(() => ({ url: "blob:full", status: "ready" })) }));
const useEntryImageMock = vi.mocked(useEntryImage);

const entry: Entry = { id: "entry-1", text: "Cream", details: "Blue tube, 50 ml", status: "open", image_updated_at: "v1" };

describe("ImageViewerSheet", () => {
  beforeEach(() => {
    useEntryImageMock.mockReturnValue({ url: "blob:full", status: "ready" });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders nothing while closed", () => {
    render(<ImageViewerSheet entry={entry} listId="list-1" open={false} onClose={vi.fn()} onEdit={vi.fn()} onToggle={vi.fn()} />);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the image, name and details in a modal dialog", () => {
    render(<ImageViewerSheet entry={entry} listId="list-1" open onClose={vi.fn()} onEdit={vi.fn()} onToggle={vi.fn()} />);

    const dialog = screen.getByRole("dialog", { name: "Cream" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByRole("img", { name: "Image of Cream" }).getAttribute("src")).toBe("blob:full");
    expect(screen.getByText("Blue tube, 50 ml")).toBeTruthy();
    expect(useEntryImageMock).toHaveBeenCalledWith("list-1", "entry-1", "v1");
  });

  it("focuses the close button and closes on Escape", () => {
    const onClose = vi.fn();
    render(<ImageViewerSheet entry={entry} listId="list-1" open onClose={onClose} onEdit={vi.fn()} onToggle={vi.fn()} />);

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close image" }));
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the focus inside the dialog", () => {
    render(<ImageViewerSheet entry={entry} listId="list-1" open onClose={vi.fn()} onEdit={vi.fn()} onToggle={vi.fn()} />);
    const close = screen.getByRole("button", { name: "Close image" });
    const edit = screen.getByRole("button", { name: "Edit" });

    edit.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(close);

    close.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(edit);
  });

  it("checks the entry off and closes", () => {
    const onClose = vi.fn();
    const onToggle = vi.fn();
    render(<ImageViewerSheet entry={entry} listId="list-1" open onClose={onClose} onEdit={vi.fn()} onToggle={onToggle} />);

    fireEvent.click(screen.getByRole("button", { name: "Check off" }));

    expect(onToggle).toHaveBeenCalledWith(entry);
    expect(onClose).toHaveBeenCalled();
  });

  it("offers to reopen a done entry", () => {
    render(<ImageViewerSheet entry={{ ...entry, status: "done" }} listId="list-1" open onClose={vi.fn()} onEdit={vi.fn()} onToggle={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Reopen" })).toBeTruthy();
  });

  it("opens the edit sheet", () => {
    const onEdit = vi.fn();
    render(<ImageViewerSheet entry={entry} listId="list-1" open onClose={vi.fn()} onEdit={onEdit} onToggle={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));

    expect(onEdit).toHaveBeenCalledWith(entry);
  });

  it("says so when the image cannot be loaded", () => {
    useEntryImageMock.mockReturnValue({ url: null, status: "error" });
    render(<ImageViewerSheet entry={entry} listId="list-1" open onClose={vi.fn()} onEdit={vi.fn()} onToggle={vi.fn()} />);

    expect(screen.getByText("The image could not be loaded.")).toBeTruthy();
  });
});
