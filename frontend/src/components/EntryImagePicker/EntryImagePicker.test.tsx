import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import type { ReactElement } from "react";
import "../../i18n";
import { compressImage, ImageDecodeError, ImageTooLargeError } from "../../utils/imageCompression";
import { useEntryImage } from "../../hooks/useEntryImage";
import { useIsOffline } from "../../hooks/useIsOffline";
import EntryImagePicker from "./EntryImagePicker";
import type { EntryImageChange, ExistingEntryImage } from "./EntryImagePicker";

vi.mock("../../utils/imageCompression", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/imageCompression")>()),
  compressImage: vi.fn()
}));
vi.mock("../../hooks/useEntryImage", () => ({ useEntryImage: vi.fn(() => ({ url: null, status: "idle" })) }));
vi.mock("../../hooks/useIsOffline", () => ({ useIsOffline: vi.fn(() => false) }));

const compressImageMock = vi.mocked(compressImage);
const useEntryImageMock = vi.mocked(useEntryImage);
const useIsOfflineMock = vi.mocked(useIsOffline);

function Harness({ existing, onChangeSpy }: { existing?: ExistingEntryImage; onChangeSpy: (change: EntryImageChange) => void }): ReactElement {
  const [value, setValue] = useState<EntryImageChange>({ kind: "keep" });

  return (
    <EntryImagePicker
      existing={existing}
      value={value}
      onChange={(change) => {
        onChangeSpy(change);
        setValue(change);
      }}
    />
  );
}

describe("EntryImagePicker", () => {
  const compressed = new Blob(["small"], { type: "image/webp" });

  beforeEach(() => {
    compressImageMock.mockReset();
    compressImageMock.mockResolvedValue(compressed);
    useEntryImageMock.mockReturnValue({ url: null, status: "idle" });
    useIsOfflineMock.mockReturnValue(false);
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("offers camera and gallery inputs for images and the hint", () => {
    render(<Harness onChangeSpy={vi.fn()} />);

    expect(screen.getByText("Image (optional)")).toBeTruthy();
    const camera = screen.getByTestId("entry-image-camera-input");
    const gallery = screen.getByTestId("entry-image-gallery-input");
    expect(camera.getAttribute("accept")).toBe("image/*");
    expect(camera.getAttribute("capture")).toBe("environment");
    expect(gallery.getAttribute("accept")).toBe("image/*");
    expect(gallery.hasAttribute("capture")).toBe(false);
    expect(screen.getByText("Shrunk before upload; location data is removed.")).toBeTruthy();
  });

  it("compresses a chosen file, reports it and shows the preview", async () => {
    const onChange = vi.fn();
    render(<Harness onChangeSpy={onChange} />);
    const file = new File(["big"], "cream.jpg", { type: "image/jpeg" });

    fireEvent.change(screen.getByTestId("entry-image-gallery-input"), { target: { files: [file] } });

    await waitFor(() => { expect(onChange).toHaveBeenCalledWith({ kind: "set", blob: compressed }); });
    expect(compressImageMock).toHaveBeenCalledWith(file);
    expect((await screen.findByRole("img", { name: "Image preview" })).getAttribute("src")).toBe("blob:preview");
  });

  it("removes a new image again", async () => {
    const onChange = vi.fn();
    render(<Harness onChangeSpy={onChange} />);
    fireEvent.change(screen.getByTestId("entry-image-camera-input"), { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    await screen.findByRole("img", { name: "Image preview" });

    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));

    expect(onChange).toHaveBeenLastCalledWith({ kind: "keep" });
    expect(screen.queryByRole("img", { name: "Image preview" })).toBeNull();
  });

  it("shows an existing image and marks it for removal", () => {
    useEntryImageMock.mockReturnValue({ url: "blob:existing", status: "ready" });
    const onChange = vi.fn();
    render(<Harness existing={{ listId: "list-1", entryId: "entry-1", version: "v1" }} onChangeSpy={onChange} />);

    expect(screen.getByRole("img", { name: "Image preview" }).getAttribute("src")).toBe("blob:existing");
    expect(useEntryImageMock).toHaveBeenCalledWith("list-1", "entry-1", "v1");

    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));

    expect(onChange).toHaveBeenLastCalledWith({ kind: "remove" });
    expect(screen.queryByRole("img", { name: "Image preview" })).toBeNull();
  });

  it("takes an image pasted into the page", async () => {
    const onChange = vi.fn();
    render(<Harness onChangeSpy={onChange} />);
    const file = new File(["x"], "pasted.png", { type: "image/png" });
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [file], items: [] } });

    act(() => { document.dispatchEvent(event); });

    await waitFor(() => { expect(onChange).toHaveBeenCalledWith({ kind: "set", blob: compressed }); });
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves a text paste alone", () => {
    render(<Harness onChangeSpy={vi.fn()} />);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [], items: [] } });

    act(() => { document.dispatchEvent(event); });

    expect(event.defaultPrevented).toBe(false);
    expect(compressImageMock).not.toHaveBeenCalled();
  });

  it("reads an image from the clipboard with the paste button", async () => {
    const image = new Blob(["x"], { type: "image/png" });
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { read: vi.fn(async () => [{ types: ["text/plain", "image/png"], getType: vi.fn(async () => image) }]) }
    });
    const onChange = vi.fn();
    render(<Harness onChangeSpy={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Paste" }));

    await waitFor(() => { expect(onChange).toHaveBeenCalledWith({ kind: "set", blob: compressed }); });
    expect(compressImageMock).toHaveBeenCalledWith(image);
  });

  it("says so when the clipboard holds no image", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { read: vi.fn(async () => [{ types: ["text/plain"], getType: vi.fn() }]) } });
    render(<Harness onChangeSpy={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Paste" }));

    expect(await screen.findByText("The clipboard does not contain an image.")).toBeTruthy();
  });

  it("hides the paste button without the clipboard API", () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
    render(<Harness onChangeSpy={vi.fn()} />);

    expect(screen.queryByRole("button", { name: "Paste" })).toBeNull();
  });

  it("shows compression errors inline", async () => {
    compressImageMock.mockRejectedValueOnce(new ImageDecodeError()).mockRejectedValueOnce(new ImageTooLargeError());
    render(<Harness onChangeSpy={vi.fn()} />);
    const input = screen.getByTestId("entry-image-gallery-input");

    fireEvent.change(input, { target: { files: [new File(["x"], "a.heic", { type: "image/heic" })] } });
    expect(await screen.findByText("This image format cannot be read. Choose a JPEG, PNG or WebP image.")).toBeTruthy();

    fireEvent.change(input, { target: { files: [new File(["x"], "b.jpg", { type: "image/jpeg" })] } });
    expect(await screen.findByText("This image is too large, even after shrinking it.")).toBeTruthy();
  });

  it("is disabled offline and says why", () => {
    useIsOfflineMock.mockReturnValue(true);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { read: vi.fn() } });
    render(<Harness onChangeSpy={vi.fn()} />);

    expect(screen.getByText("Images can be added when you are online.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Camera" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Gallery" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Paste" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("entry-image-gallery-input") as HTMLInputElement).disabled).toBe(true);
  });

  it("ignores pasted images while offline", () => {
    useIsOfflineMock.mockReturnValue(true);
    render(<Harness onChangeSpy={vi.fn()} />);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [new File(["x"], "a.png", { type: "image/png" })], items: [] } });

    act(() => { document.dispatchEvent(event); });

    expect(compressImageMock).not.toHaveBeenCalled();
  });

  it("still offers to remove a stored photo that cannot be loaded", () => {
    useEntryImageMock.mockReturnValue({ url: null, status: "error" });
    const onChange = vi.fn();
    render(<Harness existing={{ listId: "list-1", entryId: "entry-1", version: "v1" }} onChangeSpy={onChange} />);

    expect(screen.getByText("The image could not be loaded.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));

    expect(onChange).toHaveBeenLastCalledWith({ kind: "remove" });
  });

  it("reports while it prepares a photo", async () => {
    let finish!: (blob: Blob) => void;
    compressImageMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const onBusyChange = vi.fn();
    render(<EntryImagePicker value={{ kind: "keep" }} onBusyChange={onBusyChange} onChange={vi.fn()} />);

    fireEvent.change(screen.getByTestId("entry-image-gallery-input"), { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => { expect(onBusyChange).toHaveBeenLastCalledWith(true); });

    await act(async () => { finish(compressed); });
    await waitFor(() => { expect(onBusyChange).toHaveBeenLastCalledWith(false); });
  });

  it("ignores pasted images while disabled", () => {
    render(<EntryImagePicker disabled value={{ kind: "keep" }} onChange={vi.fn()} />);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [new File(["x"], "a.png", { type: "image/png" })], items: [] } });

    act(() => { document.dispatchEvent(event); });

    expect(compressImageMock).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Camera" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("labels the group with a unique id", () => {
    render(<><Harness onChangeSpy={vi.fn()} /><Harness onChangeSpy={vi.fn()} /></>);

    const ids = screen.getAllByRole("group").map((group) => group.getAttribute("aria-labelledby"));
    expect(new Set(ids).size).toBe(2);
    expect(screen.getAllByRole("group", { name: "Image (optional)" })).toHaveLength(2);
  });
});
