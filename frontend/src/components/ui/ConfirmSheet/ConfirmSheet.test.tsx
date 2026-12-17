import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../../i18n";
import ConfirmSheet from "./ConfirmSheet";
import { useConfirmSheet } from "./useConfirmSheet";

describe("ConfirmSheet", () => {
  afterEach(cleanup);

  it("shows the question, the consequence and a named destructive action", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmSheet
        confirmLabel="Delete list"
        message="The list and its items are removed for everyone."
        open
        title="Delete this list?"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );

    const dialog = screen.getByRole("alertdialog", { name: "Delete this list?" });
    expect(dialog.textContent).toContain("The list and its items are removed for everyone.");
    expect(screen.getByRole("button", { name: "Delete list" }).className).toContain("eg-btn-danger");

    await userEvent.click(screen.getByRole("button", { name: "Delete list" }));
    expect(onConfirm).toHaveBeenCalledOnce();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("puts the focus on Cancel, so a stray Enter does not delete anything", () => {
    render(<ConfirmSheet confirmLabel="Delete list" open title="Delete this list?" onCancel={vi.fn()} onConfirm={vi.fn()} />);

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  });

  it("cancels on Escape and on a tap outside", async () => {
    const onCancel = vi.fn();

    render(<ConfirmSheet confirmLabel="Delete list" open title="Delete this list?" onCancel={onCancel} onConfirm={vi.fn()} />);

    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Close sheet" }));

    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});

describe("useConfirmSheet", () => {
  afterEach(cleanup);

  function Harness({ onResult }: { onResult: (value: boolean) => void }) {
    const { confirm, confirmSheet } = useConfirmSheet();

    return (
      <>
        <button
          type="button"
          onClick={() => void confirm({ title: "Leave this shared list?", confirmLabel: "Leave list" }).then(onResult)}
        >
          Ask
        </button>
        {confirmSheet}
      </>
    );
  }

  it("resolves true when confirmed and closes the sheet", async () => {
    const onResult = vi.fn();
    render(<Harness onResult={onResult} />);

    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await userEvent.click(screen.getByRole("button", { name: "Leave list" }));

    expect(onResult).toHaveBeenCalledWith(true);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("resolves false when cancelled", async () => {
    const onResult = vi.fn();
    render(<Harness onResult={onResult} />);

    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onResult).toHaveBeenCalledWith(false);
  });

  it("resolves false when the owner unmounts while asking", async () => {
    const { result, unmount } = renderHook(() => useConfirmSheet());
    let answer: Promise<boolean> = Promise.resolve(true);

    act(() => {
      answer = result.current.confirm({ title: "Delete this list?", confirmLabel: "Delete list" });
    });
    unmount();

    await expect(answer).resolves.toBe(false);
  });
});
