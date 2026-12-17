import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../i18n";
import ListOptionsSheet from "./ListOptionsSheet";

describe("ListOptionsSheet", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows only the leave action for non-owners", async () => {
    const onLeaveSelect = vi.fn();

    render(
      <ListOptionsSheet
        isOwner={false}
        open
        onClose={vi.fn()}
        onLeaveSelect={onLeaveSelect}
      />
    );

    expect(screen.queryByRole("button", { name: /Rename list/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Share list/ })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /Leave list/ }));

    expect(onLeaveSelect).toHaveBeenCalledOnce();
  });

  const notifications = { error: "", isDisabled: false, isPending: false, isSubscribed: false, onToggle: vi.fn() };

  it("toggles notifications in place without closing the sheet", async () => {
    const onClose = vi.fn();
    const onToggle = vi.fn();

    render(<ListOptionsSheet isOwner={false} notifications={{ ...notifications, onToggle }} open onClose={onClose} />);

    await userEvent.click(screen.getByRole("button", { name: "Enable notifications" }));

    expect(onToggle).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("offers to turn notifications off once they are on and disables the row while not ready", () => {
    const { rerender } = render(
      <ListOptionsSheet isOwner notifications={{ ...notifications, isSubscribed: true }} open onClose={vi.fn()} />
    );

    expect(screen.getByRole("button", { name: "Disable notifications" })).toBeTruthy();

    rerender(<ListOptionsSheet isOwner notifications={{ ...notifications, isDisabled: true }} open onClose={vi.fn()} />);

    expect((screen.getByRole("button", { name: "Enable notifications" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("announces a notification error inside the sheet", () => {
    render(
      <ListOptionsSheet
        isOwner={false}
        notifications={{ ...notifications, error: "This browser does not support notifications." }}
        open
        onClose={vi.fn()}
      />
    );

    expect(screen.getByRole("alert").textContent).toBe("This browser does not support notifications.");
  });

  it("shows no notification row when notifications are not available for the list", () => {
    render(<ListOptionsSheet isOwner open onClose={vi.fn()} />);

    expect(screen.queryByRole("button", { name: /notifications/ })).toBeNull();
  });

  it("lets the owner delete the list as the last option", async () => {
    const onClose = vi.fn();
    const onDeleteSelect = vi.fn();

    render(<ListOptionsSheet isOwner notifications={notifications} open onClose={onClose} onDeleteSelect={onDeleteSelect} />);

    const options = screen.getAllByRole("button").filter((button) => button.closest("[role='dialog']"));
    expect(options.at(-1)?.textContent).toContain("Delete list");

    await userEvent.click(screen.getByRole("button", { name: /Delete list/ }));

    expect(onClose).toHaveBeenCalledOnce();
    expect(onDeleteSelect).toHaveBeenCalledOnce();
  });

  it("does not offer deleting to members", () => {
    render(<ListOptionsSheet isOwner={false} open onClose={vi.fn()} onDeleteSelect={vi.fn()} />);

    expect(screen.queryByRole("button", { name: /Delete list/ })).toBeNull();
  });
});
