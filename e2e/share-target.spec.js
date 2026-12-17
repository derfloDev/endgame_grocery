import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

// Android's share sheet POSTs a multipart form to the manifest's share_target action. The test
// submits the same form from the page, so the navigation POST goes through the real production
// service worker, which keeps the image and redirects to /share. The API is mocked.
const image = readFileSync(new URL("./fixtures/cream.jpg", import.meta.url));
const list = { id: "list-1", name: "Weekly groceries", owner_name: "Demo User", is_owner: true };
const created = {
  id: "entry-9", list_id: "list-1", text: "Face cream", icon: null, details: "the blue one, 50 ml", status: "open",
  image_updated_at: null, created_at: "2026-12-17T10:00:00.000Z", updated_at: "2026-12-17T10:00:00.000Z"
};

async function fixtures(context) {
  const state = { creates: [], uploads: [], entries: [] };
  await context.addInitScript(() => {
    const payload = btoa(JSON.stringify({ sub: "user-1", exp: Math.floor(Date.now() / 1000) + 3600 }));
    localStorage.setItem("endgame_grocery.auth_token", `e30.${payload}.signature`);
    localStorage.setItem("endgame_grocery.auth_user", JSON.stringify({ id: "user-1", display_name: "Demo User" }));
    localStorage.setItem("i18nextLng", "en");
  });
  await context.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = body => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/config") return json({ registrationEnabled: true });
    if (path === "/api/auth/me") return json({ user: { id: "user-1", display_name: "Demo User" } });
    if (path === "/api/lists") return json({ lists: [list] });
    if (path === "/api/lists/list-1") return json({ list });
    if (path === "/api/lists/list-1/entries" && request.method() === "POST") {
      state.creates.push(request.postDataJSON());
      state.entries = [created];
      return json({ entry: created });
    }
    if (path === "/api/lists/list-1/entries") return json({ entries: state.entries });
    if (path === "/api/lists/list-1/entries/entry-9/image" && request.method() === "PUT") {
      state.uploads.push({ type: request.headers()["content-type"], size: request.postDataBuffer()?.length ?? 0 });
      state.entries = [{ ...created, image_updated_at: "2026-12-17T10:00:01.000Z" }];
      return json({ entry: state.entries[0] });
    }
    if (path === "/api/lists/list-1/entries/entry-9/image") {
      return route.fulfill({ contentType: "image/jpeg", body: image });
    }
    if (path.endsWith("/history")) return json({ history: [] });
    if (path.endsWith("/members")) return json({ members: [] });
    if (path === "/api/events/ticket") return json({ ticket: "test" });
    if (path === "/api/events") return route.fulfill({ contentType: "text/event-stream", body: ": connected\n\n" });
    return json({});
  });
  return state;
}

async function activeWorker(page) {
  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return registration?.active?.state;
  })).toBe("activated");
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
}

/** Submits the form Android would send, with the fixture image in its `image` field. */
async function share(page, { text }) {
  await page.evaluate(({ bytes, text }) => {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/share-target";
    form.enctype = "multipart/form-data";
    const textField = Object.assign(document.createElement("input"), { name: "text", value: text });
    const fileField = Object.assign(document.createElement("input"), { name: "image", type: "file" });
    const files = new DataTransfer();
    files.items.add(new File([new Uint8Array(bytes)], "cream.jpg", { type: "image/jpeg" }));
    fileField.files = files.files;
    form.append(textField, fileField);
    document.body.append(form);
    form.submit();
  }, { bytes: [...image], text });
}

test("a photo shared from another app becomes a new entry with that photo", async ({ page, context }) => {
  const state = await fixtures(context);
  await page.goto("/");
  await expect(page.getByText("Weekly groceries", { exact: true })).toBeVisible();
  await activeWorker(page);

  await share(page, { text: "  the blue one, 50 ml " });

  await expect(page).toHaveURL(/\/share$/);
  await expect(page.getByRole("img", { name: "Shared image" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Weekly groceries" })).toBeChecked();
  await expect(page.getByLabel("Details (from the message)")).toHaveValue("the blue one, 50 ml");
  await page.getByLabel("Entry", { exact: true }).fill("Face cream");
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page).toHaveURL(/\/lists\/list-1$/);
  expect(state.creates).toEqual([{ text: "Face cream", icon: null, details: "the blue one, 50 ml" }]);
  expect(state.uploads).toHaveLength(1);
  expect(state.uploads[0].type).toMatch(/^image\/(webp|jpeg)$/);
  expect(state.uploads[0].size).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "View image of Face cream" })).toBeVisible();

  // The share was used up: opening /share again shows the empty state.
  await page.goto("/share");
  await expect(page.getByText("No shared image found.")).toBeVisible();
});
