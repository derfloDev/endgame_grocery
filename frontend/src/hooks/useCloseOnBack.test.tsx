import { act, cleanup, render } from "@testing-library/react";
import { useState } from "react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCloseOnBack } from "./useCloseOnBack";

function Sheet({ open, onClose }: { open: boolean; onClose: () => void }): ReactElement | null {
  useCloseOnBack(open, onClose);
  return open ? <div role="dialog">sheet</div> : null;
}

function sheetStack(): unknown {
  return (window.history.state as { egSheets?: unknown } | null)?.egSheets;
}

/** Simulates the phone's Back button: the browser restores `state` and fires popstate. */
function pressBack(state: unknown): void {
  window.history.replaceState(state, "");
  window.dispatchEvent(new PopStateEvent("popstate", { state }));
}

async function flushTimers(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("useCloseOnBack", () => {
  beforeEach(() => {
    window.history.replaceState({ usr: { from: "/" }, key: "page", idx: 3 }, "");
  });

  afterEach(async () => {
    cleanup();
    // Let the history cleanup of unmounted sheets run before the next test.
    await flushTimers();
    vi.restoreAllMocks();
  });

  it("adds a history entry on the same URL while the sheet is open, keeping the router state", () => {
    const pushState = vi.spyOn(window.history, "pushState");
    const url = window.location.href;

    render(<Sheet open onClose={() => undefined} />);

    expect(pushState).toHaveBeenCalledTimes(1);
    expect(window.location.href).toBe(url);
    expect(window.history.state).toMatchObject({ usr: { from: "/" }, key: "page", idx: 3 });
    expect(sheetStack()).toHaveLength(1);
  });

  it("adds no history entry while the sheet is closed", () => {
    const pushState = vi.spyOn(window.history, "pushState");

    render(<Sheet open={false} onClose={() => undefined} />);

    expect(pushState).not.toHaveBeenCalled();
  });

  it("closes the sheet on Back instead of leaving the page", () => {
    const onClose = vi.fn();
    render(<Sheet open onClose={onClose} />);

    act(() => pressBack({ usr: { from: "/" }, key: "page", idx: 3 }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("removes its history entry when the sheet is closed another way, so Back then leaves the page", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => undefined);
    const { rerender } = render(<Sheet open onClose={() => undefined} />);

    rerender(<Sheet open={false} onClose={() => undefined} />);
    await flushTimers();

    expect(go).toHaveBeenCalledWith(-1);
  });

  it("does not go back after Back already closed the sheet", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => undefined);

    function Host(): ReactElement {
      const [open, setOpen] = useState(true);
      return <Sheet open={open} onClose={() => setOpen(false)} />;
    }

    const view = render(<Host />);
    act(() => pressBack({ key: "page", idx: 3 }));
    await flushTimers();

    expect(view.queryByRole("dialog")).toBeNull();
    expect(go).not.toHaveBeenCalled();
  });

  it("does not go back when the app navigated to another page while closing the sheet", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => undefined);
    const { rerender } = render(<Sheet open onClose={() => undefined} />);

    // A router navigation pushes a new entry without sheet state, e.g. after deleting the list.
    window.history.pushState({ key: "overview", idx: 4 }, "");
    rerender(<Sheet open={false} onClose={() => undefined} />);
    await flushTimers();

    expect(go).not.toHaveBeenCalled();
  });

  it("closes only the topmost of two stacked sheets on Back", () => {
    const closeParent = vi.fn();
    const closeChild = vi.fn();
    render(
      <>
        <Sheet open onClose={closeParent} />
        <Sheet open onClose={closeChild} />
      </>
    );
    const stack = sheetStack() as string[];

    expect(stack).toHaveLength(2);

    act(() => pressBack({ key: "page", idx: 3, egSheets: stack.slice(0, 1) }));

    expect(closeChild).toHaveBeenCalledTimes(1);
    expect(closeParent).not.toHaveBeenCalled();
  });

  it("goes back over both entries when two stacked sheets close together", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => undefined);
    const { rerender } = render(
      <>
        <Sheet open onClose={() => undefined} />
        <Sheet open onClose={() => undefined} />
      </>
    );

    rerender(
      <>
        <Sheet open={false} onClose={() => undefined} />
        <Sheet open={false} onClose={() => undefined} />
      </>
    );
    await flushTimers();

    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith(-2);
  });

  it("skips the entry of a sheet that already closed when Back lands on it", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => undefined);
    const closeEdit = vi.fn();
    // The image viewer hands over to the edit sheet: the viewer closes, the edit sheet opens on top.
    const { rerender } = render(
      <>
        <Sheet open onClose={() => undefined} />
        <Sheet open={false} onClose={closeEdit} />
      </>
    );
    rerender(
      <>
        <Sheet open={false} onClose={() => undefined} />
        <Sheet open onClose={closeEdit} />
      </>
    );
    await flushTimers();
    expect(go).not.toHaveBeenCalled();
    const stack = sheetStack() as string[];

    act(() => pressBack({ key: "page", idx: 3, egSheets: stack.slice(0, 1) }));
    await flushTimers();

    expect(closeEdit).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith(-1);
  });

  it("calls the latest onClose", () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = render(<Sheet open onClose={first} />);
    rerender(<Sheet open onClose={latest} />);

    act(() => pressBack({ key: "page", idx: 3 }));

    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });
});
