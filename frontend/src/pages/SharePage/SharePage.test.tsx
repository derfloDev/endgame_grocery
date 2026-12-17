import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../i18n";
import { createEntry, fetchEntries } from "../../api/entries";
import { uploadEntryImage } from "../../api/entryImages";
import { ApiError } from "../../api/errors";
import { fetchLists } from "../../api/lists";
import { useIsOffline } from "../../hooks/useIsOffline";
import { clearPendingShare, readPendingShare } from "../../shareTarget/pendingShareStore.js";
import { compressImage, ImageDecodeError } from "../../utils/imageCompression";
import type { Entry, List } from "../../types";
import SharePage from "./SharePage";

vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ token: "jwt-1" }) }));
vi.mock("../../hooks/useIsOffline", () => ({ useIsOffline: vi.fn(() => false) }));
vi.mock("../../shareTarget/pendingShareStore.js", () => ({
  readPendingShare: vi.fn(),
  clearPendingShare: vi.fn(async () => undefined)
}));
vi.mock("../../utils/imageCompression", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/imageCompression")>()),
  compressImage: vi.fn()
}));
vi.mock("../../api/lists", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/lists")>()),
  fetchLists: vi.fn()
}));
vi.mock("../../api/entries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/entries")>()),
  createEntry: vi.fn(),
  fetchEntries: vi.fn()
}));
vi.mock("../../api/entryImages", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/entryImages")>()),
  uploadEntryImage: vi.fn()
}));

const readPendingShareMock = vi.mocked(readPendingShare);
const clearPendingShareMock = vi.mocked(clearPendingShare);
const compressImageMock = vi.mocked(compressImage);
const fetchListsMock = vi.mocked(fetchLists);
const fetchEntriesMock = vi.mocked(fetchEntries);
const createEntryMock = vi.mocked(createEntry);
const uploadEntryImageMock = vi.mocked(uploadEntryImage);
const useIsOfflineMock = vi.mocked(useIsOffline);

const compressed = new Blob(["small"], { type: "image/webp" });
const lists = [
  { id: "list-1", name: "Weekly groceries", owner_name: "Demo", is_owner: true },
  { id: "list-2", name: "Drugstore", owner_name: "Demo", is_owner: true }
] as List[];

function entry(overrides: Partial<Entry> & { id: string }): Entry {
  return { text: "Milk", icon: null, details: null, status: "open", image_updated_at: null, ...overrides } as Entry;
}

function ListPage() {
  const { id } = useParams();
  return <div>list page {id}</div>;
}

function renderSharePage() {
  return render(
    <MemoryRouter initialEntries={["/share"]}>
      <Routes>
        <Route element={<SharePage />} path="/share" />
        <Route element={<ListPage />} path="/lists/:id" />
        <Route element={<div>overview page</div>} path="/" />
      </Routes>
    </MemoryRouter>
  );
}

describe("SharePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readPendingShareMock.mockResolvedValue({
      image: new Blob(["jpeg"], { type: "image/jpeg" }),
      title: "Cream",
      text: "  the blue one, 50 ml  ",
      url: "",
      receivedAt: 1
    });
    compressImageMock.mockResolvedValue(compressed);
    fetchListsMock.mockResolvedValue({ lists });
    fetchEntriesMock.mockResolvedValue({ entries: [] });
    useIsOfflineMock.mockReturnValue(false);
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:shared"), revokeObjectURL: vi.fn() }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("says so when there is no shared image and links to the overview", async () => {
    readPendingShareMock.mockResolvedValue(null);
    renderSharePage();

    expect(await screen.findByText("No shared image found.")).toBeTruthy();
    // The photo is lost when the share reached the server before the service worker was active.
    expect(screen.getByText(/If you just shared a photo, please share it again\./)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Go to overview" }));
    expect(await screen.findByText("overview page")).toBeTruthy();
  });

  it("treats a share without an image as no shared image", async () => {
    readPendingShareMock.mockResolvedValue({ image: null, title: "", text: "hi", url: "", receivedAt: 1 });
    renderSharePage();

    expect(await screen.findByText("No shared image found.")).toBeTruthy();
    expect(compressImageMock).not.toHaveBeenCalled();
  });

  it("shows the shrunk preview, preselects the first list and prefills the details from the message", async () => {
    renderSharePage();

    const preview = await screen.findByRole("img", { name: "Shared image" });
    expect(preview.getAttribute("src")).toBe("blob:shared");
    expect(URL.createObjectURL).toHaveBeenCalledWith(compressed);
    expect(screen.getByText("Shrunk and saved without location data.")).toBeTruthy();
    const listGroup = await screen.findByRole("group", { name: "List" });
    expect((within(listGroup).getByRole("radio", { name: "Weekly groceries" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("radio", { name: "New entry" }) as HTMLInputElement).checked).toBe(true);
    const text = screen.getByLabelText("Entry") as HTMLInputElement;
    expect(text.value).toBe("");
    expect(text.placeholder).toBe("What is in the image?");
    expect((screen.getByLabelText("Details (from the message)") as HTMLTextAreaElement).value).toBe("the blue one, 50 ml");
  });

  it("falls back to the title and then the link for the details", async () => {
    readPendingShareMock.mockResolvedValue({ image: new Blob(["j"]), title: " Cream ", text: " ", url: "https://x.example", receivedAt: 1 });
    renderSharePage();
    expect(((await screen.findByLabelText("Details (from the message)")) as HTMLTextAreaElement).value).toBe("Cream");

    cleanup();
    readPendingShareMock.mockResolvedValue({ image: new Blob(["j"]), title: "", text: "", url: "https://x.example", receivedAt: 1 });
    renderSharePage();
    expect(((await screen.findByLabelText("Details (from the message)")) as HTMLTextAreaElement).value).toBe("https://x.example");
  });

  it("creates a new entry in the chosen list, uploads the image, forgets the share and opens the list", async () => {
    createEntryMock.mockResolvedValue({ entry: entry({ id: "entry-9", text: "Face cream" }) });
    uploadEntryImageMock.mockResolvedValue({ entry: entry({ id: "entry-9", text: "Face cream", image_updated_at: "v1" }) });
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });

    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await userEvent.click(await screen.findByRole("radio", { name: "Drugstore" }));
    await userEvent.type(screen.getByLabelText("Entry"), "Face cream");
    await userEvent.click(save);

    expect(await screen.findByText("list page list-2")).toBeTruthy();
    expect(createEntryMock).toHaveBeenCalledWith("list-2", "jwt-1", { text: "Face cream", icon: null, details: "the blue one, 50 ml" });
    expect(uploadEntryImageMock).toHaveBeenCalledWith("list-2", "entry-9", compressed, "jwt-1");
    expect(clearPendingShareMock).toHaveBeenCalledTimes(1);
  });

  it("attaches the image to an open entry and marks entries whose image it replaces", async () => {
    fetchEntriesMock.mockResolvedValue({
      entries: [
        entry({ id: "e-1", text: "Cream", image_updated_at: "v1" }),
        entry({ id: "e-2", text: "Soap" }),
        entry({ id: "e-3", text: "Shampoo", status: "done" })
      ]
    });
    uploadEntryImageMock.mockResolvedValue({ entry: entry({ id: "e-1", text: "Cream", image_updated_at: "v2" }) });
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });

    await userEvent.click(await screen.findByRole("radio", { name: "Attach to entry" }));
    const entries = await screen.findByRole("group", { name: "Open entries" });
    expect(within(entries).queryByRole("radio", { name: /Shampoo/ })).toBeNull();
    expect(within(entries).getByText("replaces image")).toBeTruthy();
    expect(screen.queryByLabelText("Entry")).toBeNull();
    await userEvent.click(within(entries).getByRole("radio", { name: /Cream/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("list page list-1")).toBeTruthy();
    expect(fetchEntriesMock).toHaveBeenCalledWith("list-1", "jwt-1");
    expect(createEntryMock).not.toHaveBeenCalled();
    expect(uploadEntryImageMock).toHaveBeenCalledWith("list-1", "e-1", compressed, "jwt-1");
    expect(clearPendingShareMock).toHaveBeenCalledTimes(1);
  });

  it("disables attaching when the list has no open entries", async () => {
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });

    expect(await screen.findByText("No open entries in this list.")).toBeTruthy();
    expect((screen.getByRole("radio", { name: "Attach to entry" }) as HTMLInputElement).disabled).toBe(true);
  });

  it("keeps the share and cannot save while offline", async () => {
    useIsOfflineMock.mockReturnValue(true);
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });
    await userEvent.type(screen.getByLabelText("Entry"), "Cream");

    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Saving needs a connection. The image stays here until you are online.")).toBeTruthy();
    expect(clearPendingShareMock).not.toHaveBeenCalled();
  });

  it("keeps the new entry and the share when the upload fails, and offers to attach it again", async () => {
    createEntryMock.mockResolvedValue({ entry: entry({ id: "entry-9", text: "Cream" }) });
    uploadEntryImageMock.mockRejectedValueOnce(new ApiError("Request failed.", 500));
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });
    await userEvent.type(screen.getByLabelText("Entry"), "Cream");
    fetchEntriesMock.mockResolvedValue({ entries: [entry({ id: "entry-9", text: "Cream" })] });

    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("The entry was saved, but the image was not. Try attaching it again.")).toBeTruthy();
    expect(clearPendingShareMock).not.toHaveBeenCalled();
    expect((screen.getByRole("radio", { name: "Attach to entry" }) as HTMLInputElement).checked).toBe(true);
    const entries = await screen.findByRole("group", { name: "Open entries" });
    await waitFor(() => { expect((within(entries).getByRole("radio", { name: /Cream/ }) as HTMLInputElement).checked).toBe(true); });

    uploadEntryImageMock.mockResolvedValueOnce({ entry: entry({ id: "entry-9", text: "Cream", image_updated_at: "v1" }) });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("list page list-1")).toBeTruthy();
    expect(createEntryMock).toHaveBeenCalledTimes(1);
  });

  it("shows the server's reason when the entry cannot be created", async () => {
    createEntryMock.mockRejectedValue(new ApiError("Only JPEG or WebP images can be saved.", 415, "entry_image.unsupported_type"));
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });
    await userEvent.type(screen.getByLabelText("Entry"), "Cream");

    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Only JPEG or WebP images can be saved.");
    expect(clearPendingShareMock).not.toHaveBeenCalled();
  });

  it("does not treat a create that was queued as saved", async () => {
    createEntryMock.mockResolvedValue({ queued: true } as never);
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });
    await userEvent.type(screen.getByLabelText("Entry"), "Cream");

    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(uploadEntryImageMock).not.toHaveBeenCalled();
    expect(clearPendingShareMock).not.toHaveBeenCalled();
  });

  it("explains a shared file it cannot read", async () => {
    compressImageMock.mockRejectedValue(new ImageDecodeError());
    renderSharePage();

    expect(await screen.findByText("This image format cannot be read. Choose a JPEG, PNG or WebP image.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("asks to create a list first when there is none", async () => {
    fetchListsMock.mockResolvedValue({ lists: [] });
    renderSharePage();

    expect(await screen.findByText("Create a list first.")).toBeTruthy();
  });

  it("forgets the share on cancel and goes to the overview", async () => {
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByText("overview page")).toBeTruthy();
    expect(clearPendingShareMock).toHaveBeenCalledTimes(1);
  });

  it("does not keep an entry of another list selected while the next list loads", async () => {
    fetchEntriesMock.mockImplementation(async (listId: string) =>
      listId === "list-1" ? { entries: [entry({ id: "e-1", text: "Cream" })] } : new Promise(() => {}));
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });
    await userEvent.click(await screen.findByRole("radio", { name: "Attach to entry" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Cream/ }));
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);

    await userEvent.click(screen.getByRole("radio", { name: "Drugstore" }));

    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(uploadEntryImageMock).not.toHaveBeenCalled();
  });

  it("stays on a new entry after switching through a list without open entries", async () => {
    fetchEntriesMock.mockImplementation(async (listId: string) =>
      ({ entries: listId === "list-1" ? [entry({ id: "e-1", text: "Cream" })] : [] }));
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });
    await userEvent.click(await screen.findByRole("radio", { name: "Attach to entry" }));

    await userEvent.click(screen.getByRole("radio", { name: "Drugstore" }));
    await screen.findByText("No open entries in this list.");
    await userEvent.type(screen.getByLabelText("Entry"), "Soap");
    await userEvent.click(screen.getByRole("radio", { name: "Weekly groceries" }));
    await waitFor(() => { expect((screen.getByRole("radio", { name: "Attach to entry" }) as HTMLInputElement).disabled).toBe(false); });

    expect((screen.getByRole("radio", { name: "New entry" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Entry") as HTMLInputElement).value).toBe("Soap");
  });

  it("names each choice group once and explains why attaching is unavailable", async () => {
    renderSharePage();
    await screen.findByRole("img", { name: "Shared image" });
    await screen.findByText("No open entries in this list.");

    expect(screen.getAllByRole("group", { name: "List" })).toHaveLength(1);
    expect(screen.queryByRole("radiogroup", { name: "List" })).toBeNull();
    const attach = screen.getByRole("radio", { name: "Attach to entry" });
    expect(attach.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(attach.getAttribute("aria-describedby")!)?.textContent).toBe("No open entries in this list.");
  });
});
