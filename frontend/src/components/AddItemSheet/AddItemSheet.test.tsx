import { readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../index.css";
import AddItemSheet from "./AddItemSheet";
import { primeIconWorker } from "../../workers/iconWorkerClient";

vi.mock("../../workers/iconWorkerClient", () => ({ primeIconWorker: vi.fn() }));
vi.mock("../../utils/imageCompression", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/imageCompression")>()),
  compressImage: vi.fn(async () => new Blob(["small"], { type: "image/webp" }))
}));
vi.mock("../../hooks/useEntryImage", () => ({ useEntryImage: vi.fn(() => ({ url: null, status: "idle" })) }));

const cssSource = [
  "../../index.css",
  "../../styles/shared.css",
  "../ui/BottomSheet/BottomSheet.module.css",
  "../ui/FAB/FAB.module.css",
  "../AutocompleteSuggestions/AutocompleteSuggestions.module.css",
  "./AddItemSheet.module.css"
]
  .map((filePath) => readFileSync(path.resolve(import.meta.dirname, filePath), "utf8"))
  .join("\n");

function requireElement<T extends Element>(element: T | null): T {
  if (!element) {
    throw new Error("Expected element to exist.");
  }

  return element;
}

vi.mock("../../context/AuthContext", () => ({
  useAuth: vi.fn(() => ({
    token: "token-1"
  }))
}));

vi.mock("../../hooks/useAutocomplete", () => ({
  useAutocomplete: vi.fn((listId, text) => {
    if (listId === "list-1" && text === "Tom") {
      return {
        suggestions: [
          { text: "Tomaten", icon: "IconSalad" },
          { text: "Tomatenmark", icon: "IconBottle" }
        ],
        loading: false
      };
    }

    return {
      suggestions: [],
      loading: false
    };
  })
}));

vi.mock("../../hooks/useIconSuggestion", () => ({
  useIconSuggestion: vi.fn((text) => {
    if (text === "Milch") {
      return { iconName: "IconMilk", topMatches: [], loading: false };
    }

    if (text === "Banane") {
      return { iconName: "Banana", topMatches: [], loading: false };
    }

    if (text === "Gemüse") {
      return {
        iconName: "IconSalad",
        topMatches: ["IconSalad", "IconLeaf", "IconCarrot"],
        loading: false
      };
    }

    if (text === "Mil") {
      return { iconName: null, topMatches: [], loading: true };
    }

    return { iconName: null, topMatches: [], loading: false };
  })
}));

describe("AddItemSheet", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("primes the worker only when the sheet opens", () => {
    const props = { listId: "list-1", onAdd: vi.fn(), onClose: vi.fn() };
    const view = render(<AddItemSheet {...props} open={false} />);
    expect(primeIconWorker).not.toHaveBeenCalled();

    view.rerender(<AddItemSheet {...props} open />);
    expect(primeIconWorker).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("Add item"), { target: { value: "Milch" } });
    expect(primeIconWorker).toHaveBeenCalledTimes(1);
    view.rerender(<AddItemSheet {...props} open={false} />);
    expect(primeIconWorker).toHaveBeenCalledTimes(1);
    view.rerender(<AddItemSheet {...props} open />);
    expect(primeIconWorker).toHaveBeenCalledTimes(2);
  });

  it("renders the optional details field with the expected placeholder", () => {
    render(<AddItemSheet listId="list-1" open onAdd={vi.fn()} onClose={vi.fn()} />);

    expect(screen.getByLabelText("Details (optional)")).toBeTruthy();
    expect(screen.getByPlaceholderText("Description, amount...")).toBeTruthy();
    expect(cssSource).toMatch(
      /\.bottom-sheet\s*\{[^}]*padding:\s*var\(--space-5\)\s+var\(--space-4\)\s+var\(--space-5\);/s
    );
    expect(cssSource).toMatch(
      /\.add-item-disclosure\s*\{[^}]*display:\s*grid;[^}]*gap:\s*0;[^}]*\}/s
    );
    expect(cssSource).toMatch(
      /\.add-item-disclosure--open\s*\{[^}]*gap:\s*var\(--space-2\);[^}]*\}/s
    );
    expect(cssSource).toMatch(
      /\.add-item-actions\s*\{[^}]*margin-top:\s*-8px;[^}]*\}/s
    );
  });

  it("shows the resolved icon preview and submits it with the item text", async () => {
    const onAdd = vi.fn();
    const { container } = render(<AddItemSheet listId="list-1" open onAdd={onAdd} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Add item"), { target: { value: "Milch" } });

    expect(screen.getByRole("button", { name: "Change icon" })).toBeTruthy();
    expect(container.querySelector("[data-testid='add-item-icon-preview'] svg")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Add Item" }));

    expect(onAdd).toHaveBeenCalledWith("Milch", "IconMilk", "", { kind: "keep" });
  }, 20000);

  it("names the icon browser toggle after what it does and reports whether it is open", async () => {
    render(<AddItemSheet listId="list-1" open onAdd={vi.fn()} onClose={vi.fn()} />);

    const toggleButton = screen.getByRole("button", { name: "Change icon" });
    expect(toggleButton.getAttribute("aria-expanded")).toBe("false");
    expect(toggleButton.getAttribute("aria-controls")).toBe(screen.getByTestId("add-item-icon-browser").id);

    await userEvent.click(toggleButton);

    expect(screen.getByRole("button", { name: "Hide icons" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("gives the icon browser toggle a touch target of at least 44px", () => {
    const toggleRule = cssSource.match(/\.add-item-more-btn\s*\{[^}]*\}/s)?.[0] ?? "";

    expect(toggleRule).toMatch(/min-height:\s*44px;/);
  });

  it("styles the icon browser toggle as an inline text link", () => {
    render(<AddItemSheet listId="list-1" open onAdd={vi.fn()} onClose={vi.fn()} />);

    const toggleButton = screen.getByRole("button", { name: "Change icon" });
    const toggleRule = cssSource.match(/\.add-item-more-btn\s*\{[^}]*\}/s)?.[0] ?? "";
    const toggleInteractionRule =
      cssSource.match(/\.add-item-more-btn:hover,\s*\.add-item-more-btn:focus-visible\s*\{[^}]*\}/s)?.[0] ??
      "";

    expect(toggleButton.className).toContain("add-item-more-btn");
    expect((toggleButton as HTMLButtonElement).type).toBe("button");
    expect(toggleRule).toMatch(/width:\s*fit-content;/);
    expect(toggleRule).toMatch(/padding:\s*0\.15rem 0;/);
    expect(toggleRule).toMatch(/border:\s*0;/);
    expect(toggleRule).toMatch(/background:\s*none;/);
    expect(toggleRule).toMatch(/font-size:\s*0\.9rem;/);
    expect(toggleRule).toMatch(/text-decoration:\s*underline;/);
    expect(toggleRule).toMatch(/text-decoration-color:\s*transparent;/);
    expect(toggleInteractionRule).toMatch(/text-decoration-color:\s*currentColor;/);
    expect(toggleInteractionRule).toMatch(/opacity:\s*0\.85;/);
  });

  it("expands the inline icon browser, filters icons, and submits the manually selected icon", async () => {
    const onAdd = vi.fn();
    const { container } = render(<AddItemSheet listId="list-1" open onAdd={onAdd} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Add item"), { target: { value: "Gemüse" } });

    expect(screen.getByRole("group", { name: "Suggested icons" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose Leaf" })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Choose Leaf" }));
    expect(container.querySelector("[data-testid='add-item-icon-preview'] svg")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Change icon" }));
    expect(screen.getByRole("dialog", { name: "Add Item" }).className).toContain("bottom-sheet--browser-open");
    expect(screen.queryByRole("dialog", { name: "Choose Icon" })).toBeNull();
    expect(screen.getByLabelText("Add item")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add Item" })).toBeTruthy();
    const iconBrowser = screen.getByTestId("add-item-icon-browser");
    const iconBrowserInner = screen.getByTestId("add-item-icon-browser-inner");
    const iconSearchInput = screen.getByLabelText("Search icons");
    expect(iconBrowser).toBeTruthy();
    expect(iconBrowserInner).toBeTruthy();
    expect(iconBrowser.className).toContain("add-item-icon-browser--open");
    expect(iconBrowser.getAttribute("aria-hidden")).toBe("false");
    expect(iconBrowser.hasAttribute("inert")).toBe(false);
    await waitFor(() => {
      expect(document.activeElement).toBe(iconSearchInput);
    });
    expect(screen.getByRole("button", { name: "Hide icons" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Zurück" })).toBeNull();
    expect(screen.getAllByTestId("add-item-icon-browser-grid")).toHaveLength(1);

    fireEvent.change(iconSearchInput, { target: { value: "trash" } });
    expect(screen.queryByRole("button", { name: "Browse Milk" })).toBeNull();
    expect(screen.getByRole("button", { name: "Browse Trash" })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Browse Trash" }));

    expect(screen.getByLabelText("Search icons")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Add Item" }).className).not.toContain("bottom-sheet--browser-open");
    expect(iconBrowser.className).not.toContain("add-item-icon-browser--open");
    expect(iconBrowser.getAttribute("aria-hidden")).toBe("true");
    expect(iconBrowser.getAttribute("inert")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Change icon" })).toBeTruthy();
    expect(container.querySelector("[data-testid='add-item-icon-preview'] svg")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Add Item" }));

    expect(onAdd).toHaveBeenCalledWith("Gemüse", "IconTrash", "", { kind: "keep" });
  }, 20000);

  it("submits typed details as the third onAdd argument", async () => {
    const onAdd = vi.fn();
    render(<AddItemSheet listId="list-1" open onAdd={onAdd} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Add item"), { target: { value: "Reis" } });
    fireEvent.change(screen.getByLabelText("Details (optional)"), { target: { value: "500 g" } });
    await userEvent.click(screen.getByRole("button", { name: "Add Item" }));

    expect(onAdd).toHaveBeenCalledWith("Reis", null, "500 g", { kind: "keep" });
  });

  it("submits the title input with Enter and exposes a done keyboard action", () => {
    const onAdd = vi.fn();
    render(<AddItemSheet listId="list-1" open onAdd={onAdd} onClose={vi.fn()} />);

    const titleInput = screen.getByLabelText("Add item");
    fireEvent.change(titleInput, { target: { value: "Reis" } });
    fireEvent.keyDown(titleInput, { key: "Enter" });

    expect(titleInput.getAttribute("enterkeyhint")).toBe("done");
    expect(onAdd).toHaveBeenCalledWith("Reis", null, "", { kind: "keep" });
  });

  it("supports edit mode with prefilled text and icon state", async () => {
    const onAdd = vi.fn();
    const { container } = render(
      <AddItemSheet
        initialDetails="2L"
        initialIconName="IconMilk"
        initialText="Milch"
        listId="list-1"
        mode="edit"
        open
        onAdd={onAdd}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByRole("dialog", { name: "Edit Item" })).toBeTruthy();
    expect((screen.getByLabelText("Edit item") as HTMLInputElement).value).toBe("Milch");
    expect((screen.getByLabelText("Details (optional)") as HTMLInputElement).value).toBe("2L");
    expect(container.querySelector("[data-testid='add-item-icon-preview'] svg")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save Item" })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Change icon" }));
    expect((screen.getByLabelText("Edit item") as HTMLInputElement).value).toBe("Milch");
    expect(screen.getByRole("button", { name: "Save Item" })).toBeTruthy();
    const iconBrowser = screen.getByTestId("add-item-icon-browser");
    const iconSearchInput = screen.getByLabelText("Search icons");
    expect(iconBrowser.className).toContain("add-item-icon-browser--open");
    expect(screen.getByRole("button", { name: "Hide icons" })).toBeTruthy();
    await waitFor(() => {
      expect(document.activeElement).toBe(iconSearchInput);
    });
    fireEvent.change(iconSearchInput, { target: { value: "banana" } });
    await userEvent.click(screen.getByRole("button", { name: "Browse Banana" }));

    expect(screen.getByLabelText("Search icons")).toBeTruthy();
    expect(iconBrowser.className).not.toContain("add-item-icon-browser--open");
    expect(container.querySelector("[data-testid='add-item-icon-preview'] svg")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Save Item" }));

    expect(onAdd).toHaveBeenCalledWith("Milch", "Banana", "2L", { kind: "keep" });
  });

  it("keeps a custom icon when only the details are edited", async () => {
    const onAdd = vi.fn();
    render(
      <AddItemSheet
        initialDetails="2L"
        initialIconName="IconCarrot"
        initialText="Milch"
        listId="list-1"
        mode="edit"
        open
        onAdd={onAdd}
        onClose={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText("Details (optional)"), { target: { value: "3L" } });
    await userEvent.click(screen.getByRole("button", { name: "Save Item" }));

    // "Milch" would suggest IconMilk; the stored icon must win while the text is untouched.
    expect(onAdd).toHaveBeenCalledWith("Milch", "IconCarrot", "3L", { kind: "keep" });
  });

  it("adopts the new suggestion once the text of an edited entry changes", async () => {
    const onAdd = vi.fn();
    render(
      <AddItemSheet
        initialIconName="IconCarrot"
        initialText="Tee"
        listId="list-1"
        mode="edit"
        open
        onAdd={onAdd}
        onClose={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText("Edit item"), { target: { value: "Milch" } });
    await userEvent.click(screen.getByRole("button", { name: "Save Item" }));

    expect(onAdd).toHaveBeenCalledWith("Milch", "IconMilk", "", { kind: "keep" });
  });

  it("never overwrites an icon the user picked while editing", async () => {
    const onAdd = vi.fn();
    render(
      <AddItemSheet
        initialIconName="IconCarrot"
        initialText="Tee"
        listId="list-1"
        mode="edit"
        open
        onAdd={onAdd}
        onClose={vi.fn()}
      />
    );

    await userEvent.click(screen.getByRole("button", { name: "Change icon" }));
    fireEvent.change(screen.getByLabelText("Search icons"), { target: { value: "banana" } });
    await userEvent.click(screen.getByRole("button", { name: "Browse Banana" }));
    fireEvent.change(screen.getByLabelText("Edit item"), { target: { value: "Milch" } });
    await userEvent.click(screen.getByRole("button", { name: "Save Item" }));

    expect(onAdd).toHaveBeenCalledWith("Milch", "Banana", "", { kind: "keep" });
  });

  it("keeps an entry without an icon iconless when only the details change", async () => {
    const onAdd = vi.fn();
    render(
      <AddItemSheet
        initialIconName={null}
        initialText="Milch"
        listId="list-1"
        mode="edit"
        open
        onAdd={onAdd}
        onClose={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText("Details (optional)"), { target: { value: "2L" } });
    await userEvent.click(screen.getByRole("button", { name: "Save Item" }));

    expect(onAdd).toHaveBeenCalledWith("Milch", null, "2L", { kind: "keep" });
  });

  it("shows a loading indicator while the icon suggestion is resolving", async () => {
    render(<AddItemSheet listId="list-1" open onAdd={vi.fn()} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Add item"), { target: { value: "Mil" } });

    expect(screen.getByLabelText("Loading icon suggestion")).toBeTruthy();
    expect(screen.queryByTestId("add-item-icon-preview")).toBeNull();
  });

  it("uses a not-allowed cursor for the disabled submit button", () => {
    render(<AddItemSheet listId="list-1" open onAdd={vi.fn()} onClose={vi.fn()} />);

    const submitButton = screen.getByRole("button", { name: "Add Item" });

    expect((submitButton as HTMLButtonElement).disabled).toBe(true);
    expect(cssSource).toMatch(
      /\.button-primary:disabled,\s*\.eg-btn-primary:disabled\s*\{[^}]*cursor:\s*not-allowed;/s
    );
  });

  it("renders autocomplete chips for typed input and adds the selected suggestion without closing the sheet", async () => {
    const onAdd = vi.fn().mockResolvedValue(true);
    const { container } = render(<AddItemSheet listId="list-1" open onAdd={onAdd} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Add item"), { target: { value: "Tom" } });

    const inputWrap = requireElement(container.querySelector<HTMLElement>(".eg-input-wrap"));
    const inputAnchor = requireElement(container.querySelector<HTMLElement>(".eg-input-anchor"));
    expect(inputWrap).toBeTruthy();
    expect(inputAnchor).toBeTruthy();
    expect(screen.getByLabelText("Add item").getAttribute("autocomplete")).toBe("off");
    expect(within(inputAnchor).getByRole("listbox", { name: "Autocomplete suggestions" })).toBeTruthy();
    expect(within(inputAnchor).getByRole("option", { name: "Tomaten" })).toBeTruthy();

    await userEvent.click(within(inputAnchor).getByRole("option", { name: "Tomaten" }));

    expect(onAdd).toHaveBeenCalledWith("Tomaten", "IconSalad", "", { kind: "keep" });
    expect(screen.getByRole("dialog", { name: "Add Item" })).toBeTruthy();
    expect((screen.getByLabelText("Add item") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Details (optional)") as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("listbox", { name: "Autocomplete suggestions" })).toBeNull();
    expect(cssSource).toMatch(
      /\.eg-input-wrap\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*row;[^}]*align-items:\s*center;[^}]*gap:\s*10px;/s
    );
    expect(cssSource).toMatch(/\.eg-input-anchor\s*\{[^}]*flex:\s*1;[^}]*position:\s*relative;/s);
    expect(cssSource).toMatch(/\.autocomplete-suggestions\s*\{[^}]*position:\s*absolute;[^}]*top:\s*calc\(100%\s*\+\s*2px\);[^}]*left:\s*0;[^}]*right:\s*0;/s);
  });

  it("closes the dropdown when clicking outside the input anchor", async () => {
    const { container } = render(<AddItemSheet listId="list-1" open onAdd={vi.fn()} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Add item"), { target: { value: "Tom" } });

    const inputAnchor = requireElement(container.querySelector<HTMLElement>(".eg-input-anchor"));
    expect(within(inputAnchor).getByRole("listbox", { name: "Autocomplete suggestions" })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Change icon" }));

    expect(screen.queryByRole("listbox", { name: "Autocomplete suggestions" })).toBeNull();
  });

  it("keeps the preview icon outside the dropdown anchor and inline to the right of the input", async () => {
    const { container } = render(<AddItemSheet listId="list-1" open onAdd={vi.fn()} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Add item"), { target: { value: "Milch" } });

    const inputWrap = requireElement(container.querySelector<HTMLElement>(".eg-input-wrap"));
    const inputAnchor = requireElement(container.querySelector<HTMLElement>(".eg-input-anchor"));
    const preview = requireElement(container.querySelector<HTMLElement>("[data-testid='add-item-icon-preview']"));

    expect(inputWrap).toBeTruthy();
    expect(inputAnchor).toBeTruthy();
    expect(preview).toBeTruthy();
    expect(inputWrap.children[0]).toBe(inputAnchor);
    expect(inputWrap.children[1]).toBe(preview);
    expect(inputAnchor.contains(preview)).toBe(false);
    expect(cssSource).toMatch(
      /\.eg-input-wrap\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*row;[^}]*align-items:\s*center;/s
    );
    expect(cssSource).toMatch(/\.eg-input-anchor\s*\{[^}]*flex:\s*1;[^}]*position:\s*relative;/s);
  });

  it("keeps the icon browser mounted while collapsed and marks it inert until opened", async () => {
    render(<AddItemSheet listId="list-1" open onAdd={vi.fn()} onClose={vi.fn()} />);

    const iconBrowser = screen.getByTestId("add-item-icon-browser");
    const iconBrowserInner = screen.getByTestId("add-item-icon-browser-inner");
    const iconBrowserRule =
      cssSource.match(/\.add-item-icon-browser\s*\{[^}]*\}/s)?.[0] ?? "";
    const iconBrowserInnerRule =
      cssSource.match(/\.add-item-icon-browser-inner\s*\{[^}]*\}/s)?.[0] ?? "";

    expect(iconBrowser).toBeTruthy();
    expect(iconBrowserInner).toBeTruthy();
    expect(iconBrowser.className).not.toContain("add-item-icon-browser--open");
    expect(iconBrowser.getAttribute("aria-hidden")).toBe("true");
    expect(iconBrowser.getAttribute("inert")).not.toBeNull();
    expect(cssSource).toMatch(
      /\.add-item-icon-browser\s*\{[^}]*display:\s*grid;[^}]*grid-template-rows:\s*0fr;[^}]*opacity:\s*0;[^}]*transition:\s*[^;]*grid-template-rows/s
    );
    expect(iconBrowserRule).toMatch(/overflow:\s*clip;/);
    expect(iconBrowserRule).toMatch(/contain:\s*layout;/);
    expect(iconBrowserInnerRule).toMatch(/overflow:\s*clip;/);
    expect(iconBrowserInnerRule).toMatch(/overflow-clip-margin:\s*12px;/);
    expect(iconBrowserInnerRule).toMatch(/display:\s*grid;/);
    expect(iconBrowserInnerRule).toMatch(/gap:\s*16px;/);
    expect(iconBrowserInnerRule).toMatch(/padding:\s*4px 4px 0;/);
    expect(iconBrowserInnerRule).toMatch(/min-height:\s*0;/);
    expect(iconBrowserInnerRule).not.toMatch(/border-top:/);
    expect(cssSource).toMatch(/\.add-item-icon-browser--open\s*\{[^}]*grid-template-rows:\s*1fr;[^}]*opacity:\s*1;/s);
    expect(cssSource).toMatch(/\.add-item-form--browser-open\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s);
    expect(cssSource).toMatch(
      /\.add-item-disclosure--browser-open\s*\{[^}]*display:\s*flex;[^}]*flex:\s*1;[^}]*flex-direction:\s*column;[^}]*min-height:\s*0;/s
    );
    expect(cssSource).toMatch(
      /\.add-item-icon-browser-inner--browser-open\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*gap:\s*16px;[^}]*overflow:\s*clip;[^}]*min-height:\s*0;/s
    );
  });

  it("keeps the FAB inset on narrow screens and prevents icon-browser collapse overflow from reaching the viewport", () => {
    expect(cssSource).toMatch(/html\s*\{[^}]*overflow-x:\s*hidden;/s);
    expect(cssSource).toMatch(/\.fab\s*\{[^}]*right:\s*max\(calc\(50%\s*-\s*195px\),\s*16px\);/s);
  });

  it("uses dynamic viewport height for the icon browser sheet", () => {
    expect(cssSource).toMatch(/\.bottom-sheet\s*\{[^}]*max-height:\s*min\(80dvh,\s*44rem\);/s);
    expect(cssSource).toMatch(/\.bottom-sheet--browser-open\s*\{[^}]*max-height:\s*min\(92dvh,\s*44rem\);/s);
    expect(cssSource).not.toMatch(/max-height:\s*min\(80vh,\s*44rem\);/);
  });

  it("scrolls the add-item input into view when it receives focus", async () => {
    const scrollIntoView = vi.fn();
    const originalScrollIntoView = window.HTMLElement.prototype.scrollIntoView;

    Object.defineProperty(window.HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView
    });

    try {
      render(<AddItemSheet listId="list-1" open onAdd={vi.fn()} onClose={vi.fn()} />);

      await userEvent.click(screen.getByLabelText("Add item"));

      expect(scrollIntoView).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "nearest"
      });
    } finally {
      Object.defineProperty(window.HTMLElement.prototype, "scrollIntoView", {
        configurable: true,
        value: originalScrollIntoView
      });
    }
  });

  describe("image", () => {
    beforeEach(() => {
      vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }));
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("places the image picker below the details field", () => {
      render(<AddItemSheet listId="list-1" open onAdd={vi.fn()} onClose={vi.fn()} />);

      const details = screen.getByLabelText("Details (optional)");
      const imageLabel = screen.getByText("Image (optional)");
      expect(details.compareDocumentPosition(imageLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("passes a chosen image as the fourth onAdd argument and resets it after adding", async () => {
      const onAdd = vi.fn().mockResolvedValue(true);
      render(<AddItemSheet listId="list-1" open onAdd={onAdd} onClose={vi.fn()} />);

      fireEvent.change(screen.getByTestId("entry-image-gallery-input"), {
        target: { files: [new File(["x"], "cream.jpg", { type: "image/jpeg" })] }
      });
      await screen.findByRole("img", { name: "Image preview" });
      await userEvent.type(screen.getByLabelText("Add item"), "Cream");
      await userEvent.click(screen.getByRole("button", { name: "Add Item" }));

      await waitFor(() => { expect(onAdd).toHaveBeenCalledTimes(1); });
      expect(onAdd.mock.calls[0][3]).toEqual({ kind: "set", blob: expect.any(Blob) });
      await waitFor(() => { expect(screen.queryByRole("img", { name: "Image preview" })).toBeNull(); });
    });

    it("keeps the chosen image when adding fails", async () => {
      const onAdd = vi.fn().mockResolvedValue(false);
      render(<AddItemSheet listId="list-1" open onAdd={onAdd} onClose={vi.fn()} />);

      fireEvent.change(screen.getByTestId("entry-image-gallery-input"), {
        target: { files: [new File(["x"], "cream.jpg", { type: "image/jpeg" })] }
      });
      await screen.findByRole("img", { name: "Image preview" });
      await userEvent.type(screen.getByLabelText("Add item"), "Cream");
      await userEvent.click(screen.getByRole("button", { name: "Add Item" }));

      await waitFor(() => { expect(onAdd).toHaveBeenCalledTimes(1); });
      expect(screen.getByRole("img", { name: "Image preview" })).toBeTruthy();
    });

    it("reports the removal of an existing image in edit mode", async () => {
      const { useEntryImage } = await import("../../hooks/useEntryImage");
      vi.mocked(useEntryImage).mockReturnValue({ url: "blob:existing", status: "ready" });
      const onAdd = vi.fn().mockResolvedValue(true);
      render(
        <AddItemSheet
          initialImage={{ listId: "list-1", entryId: "entry-1", version: "v1" }}
          initialText="Cream"
          listId="list-1"
          mode="edit"
          open
          onAdd={onAdd}
          onClose={vi.fn()}
        />
      );

      expect(screen.getByRole("img", { name: "Image preview" }).getAttribute("src")).toBe("blob:existing");
      await userEvent.click(screen.getByRole("button", { name: "Remove image" }));
      await userEvent.click(screen.getByRole("button", { name: "Save Item" }));

      await waitFor(() => { expect(onAdd).toHaveBeenCalledWith("Cream", null, "", { kind: "remove" }); });
      vi.mocked(useEntryImage).mockReturnValue({ url: null, status: "idle" });
    });
  });

  describe("image while busy", () => {
    beforeEach(() => {
      vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }));
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("does not submit while a photo is still being prepared", async () => {
      const { compressImage } = await import("../../utils/imageCompression");
      let finish!: (blob: Blob) => void;
      vi.mocked(compressImage).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
      const onAdd = vi.fn().mockResolvedValue(true);
      render(<AddItemSheet listId="list-1" open onAdd={onAdd} onClose={vi.fn()} />);

      await userEvent.type(screen.getByLabelText("Add item"), "Cream");
      fireEvent.change(screen.getByTestId("entry-image-gallery-input"), {
        target: { files: [new File(["x"], "cream.jpg", { type: "image/jpeg" })] }
      });

      const submit = screen.getByRole("button", { name: "Add Item" }) as HTMLButtonElement;
      await waitFor(() => { expect(submit.disabled).toBe(true); });
      fireEvent.keyDown(screen.getByLabelText("Add item"), { key: "Enter" });
      expect(onAdd).not.toHaveBeenCalled();

      await act(async () => { finish(new Blob(["small"], { type: "image/webp" })); });
      await waitFor(() => { expect(submit.disabled).toBe(false); });
      await userEvent.click(submit);
      await waitFor(() => { expect(onAdd).toHaveBeenCalledWith("Cream", null, "", { kind: "set", blob: expect.any(Blob) }); });
    });

    it("does not take a photo while the entry is being saved", async () => {
      let resolveAdd!: (value: boolean) => void;
      const onAdd = vi.fn(() => new Promise<boolean>((resolve) => { resolveAdd = resolve; }));
      render(<AddItemSheet listId="list-1" open onAdd={onAdd} onClose={vi.fn()} />);

      await userEvent.type(screen.getByLabelText("Add item"), "Cream");
      await userEvent.click(screen.getByRole("button", { name: "Add Item" }));

      expect((screen.getByTestId("entry-image-gallery-input") as HTMLInputElement).disabled).toBe(true);
      expect((screen.getByRole("button", { name: "Gallery" }) as HTMLButtonElement).disabled).toBe(true);
      await act(async () => { resolveAdd(true); });
      await waitFor(() => { expect((screen.getByRole("button", { name: "Gallery" }) as HTMLButtonElement).disabled).toBe(false); });
    });

    it("keeps a picked photo out of an autocomplete quick add", async () => {
      const onAdd = vi.fn().mockResolvedValue(true);
      const { container } = render(<AddItemSheet listId="list-1" open onAdd={onAdd} onClose={vi.fn()} />);
      fireEvent.change(screen.getByTestId("entry-image-gallery-input"), {
        target: { files: [new File(["x"], "cream.jpg", { type: "image/jpeg" })] }
      });
      await screen.findByRole("img", { name: "Image preview" });

      await userEvent.type(screen.getByLabelText("Add item"), "Tom");
      const suggestion = await within(container).findByRole("option", { name: /Tomaten$/ });
      await userEvent.click(suggestion);

      await waitFor(() => { expect(onAdd).toHaveBeenCalledWith("Tomaten", "IconSalad", "", { kind: "keep" }); });
      expect(screen.getByRole("img", { name: "Image preview" })).toBeTruthy();
    });
  });
});
