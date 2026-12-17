import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { vi } from "vitest";
import "../../i18n";
import ListCardHome from "./ListCardHome";

describe("ListCardHome", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows a changed count badge when a shared list has unseen changes", () => {
    render(
      <ListCardHome
        list={{
          id: "list-1",
          name: "Weekly groceries",
          is_owner: false,
          owner_name: "Alex",
          changed_count: 3
        }}
      />
    );

    expect(screen.getByText("3").className).toContain("list-card-change-badge");
  });

  it("omits the changed count badge when there are no unseen changes", () => {
    render(
      <ListCardHome
        list={{
          id: "list-1",
          name: "Weekly groceries",
          is_owner: true,
          changed_count: 0
        }}
      />
    );

    expect(screen.queryByText("0")).toBeNull();
  });

  it("shows a leave action for shared lists", async () => {
    const onLeave = vi.fn();

    render(
      <ListCardHome
        list={{
          id: "list-1",
          name: "Weekly groceries",
          is_owner: false,
          owner_name: "Alex"
        }}
        onLeave={onLeave}
      />
    );

    await userEvent.click(screen.getByRole("button", { name: "Actions for Weekly groceries" }));
    await userEvent.click(screen.getByRole("button", { name: "Leave list" }));

    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("summarizes how many items are still open", () => {
    render(<ListCardHome list={{ id: "list-1", name: "Weekly groceries", is_owner: true, open_count: 6 }} />);

    expect(screen.getByText("6 open items")).toBeTruthy();
  });

  it("says when nothing is left to buy", () => {
    render(<ListCardHome list={{ id: "list-1", name: "Weekly groceries", is_owner: true, open_count: 0 }} />);

    expect(screen.getByText("Nothing left to buy")).toBeTruthy();
  });

  it("omits the open summary for a list without counts (created offline)", () => {
    render(<ListCardHome list={{ id: "temp-list-1", name: "Weekly groceries", is_owner: true }} />);

    expect(screen.queryByText(/open item|Nothing left/)).toBeNull();
  });

  it("shows no ownership chip on an own list that nobody else uses", () => {
    render(
      <ListCardHome list={{ id: "list-1", name: "Weekly groceries", is_owner: true, member_count: 1, open_count: 2 }} />
    );

    expect(screen.queryByText("Owner")).toBeNull();
    expect(screen.queryByText(/Shared/)).toBeNull();
  });

  it("tells the owner how many people the list is shared with", () => {
    render(
      <ListCardHome list={{ id: "list-1", name: "Weekly groceries", is_owner: true, member_count: 3, open_count: 2 }} />
    );

    expect(screen.getByText("Shared with 2 people").className).toContain("eg-chip-cyan");
  });

  it("names the owner on a list shared with the user", () => {
    render(<ListCardHome list={{ id: "list-1", name: "Weekly groceries", is_owner: false, owner_name: "Alex" }} />);

    expect(screen.getByText("Shared · Alex")).toBeTruthy();
  });
});
