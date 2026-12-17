// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createShareTargetHandler } from "./shareTargetHandler.js";

function shareRequest(fields) {
  const form = new FormData();
  for (const [name, value] of fields) form.append(name, value);
  return new Request("https://grocery.example/share-target", { method: "POST", body: form });
}

describe("share target handler", () => {
  it("keeps the shared image and the trimmed text fields, then sends the app to /share", async () => {
    const savePendingShare = vi.fn(async () => undefined);
    const handler = createShareTargetHandler({ savePendingShare });
    const file = new File(["jpeg"], "cream.jpg", { type: "image/jpeg" });

    const response = await handler({ request: shareRequest([["title", " Cream "], ["text", "  the blue one \n"], ["url", ""], ["image", file]]) });

    expect(response.status).toBe(303);
    expect(new URL(response.headers.get("Location"), "https://grocery.example").pathname).toBe("/share");
    expect(savePendingShare).toHaveBeenCalledTimes(1);
    const saved = savePendingShare.mock.calls[0][0];
    expect(saved).toMatchObject({ title: "Cream", text: "the blue one", url: "" });
    expect(saved.image.type).toBe("image/jpeg");
    expect(saved.image.size).toBe(4);
  });

  it("takes the first image when the form carries several files", async () => {
    const savePendingShare = vi.fn(async () => undefined);
    const handler = createShareTargetHandler({ savePendingShare });

    await handler({
      request: shareRequest([
        ["image", new File(["text"], "note.txt", { type: "text/plain" })],
        ["image", new File(["webp"], "a.webp", { type: "image/webp" })],
        ["image", new File(["png!"], "b.png", { type: "image/png" })]
      ])
    });

    expect(savePendingShare.mock.calls[0][0].image.type).toBe("image/webp");
  });

  it("saves a share without an image when no image came along, and still redirects", async () => {
    const savePendingShare = vi.fn(async () => undefined);
    const handler = createShareTargetHandler({ savePendingShare });

    const response = await handler({ request: shareRequest([["text", "milk"], ["image", new File(["x"], "a.txt", { type: "text/plain" })]]) });

    expect(response.status).toBe(303);
    expect(savePendingShare).toHaveBeenCalledWith({ image: null, title: "", text: "milk", url: "" });
  });

  it("redirects to /share even when the form cannot be read or stored", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const savePendingShare = vi.fn(async () => { throw new Error("quota"); });
    const handler = createShareTargetHandler({ savePendingShare });
    const broken = { url: "https://grocery.example/share-target", formData: () => Promise.reject(new TypeError("bad body")) };

    expect((await handler({ request: broken })).status).toBe(303);
    expect((await handler({ request: shareRequest([["image", new File(["x"], "a.jpg", { type: "image/jpeg" })]]) })).status).toBe(303);
    expect(console.error).toHaveBeenCalledTimes(2);
    vi.mocked(console.error).mockRestore();
  });
});
