import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import pg from "pg";
import { getConfig } from "../backend/src/env.js";

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "cream.jpg");

async function createUser(request, displayName) {
  const email = `images-${randomUUID()}@e2e.test`;
  const response = await request.post("/api/test/create-verified-user", {
    data: { display_name: displayName, email, password: "password123" }
  });
  expect(response.status()).toBe(201);
  return { email, ...(await response.json()) };
}

async function createUserContext(browser, baseURL, token) {
  const context = await browser.newContext({ baseURL });
  await context.addInitScript((authToken) => {
    localStorage.setItem("endgame_grocery.auth_token", authToken);
    localStorage.setItem("i18nextLng", "en");
    // Observe the real stream's readiness; never replace its network connection or events.
    window.__imageStreams = [];
    const NativeEventSource = window.EventSource;
    window.EventSource = class extends NativeEventSource {
      constructor(...args) {
        super(...args);
        window.__imageStreams.push(this);
      }
    };
  }, token);
  return context;
}

/** A thumbnail counts as shown once its image is decoded, not when the button exists. */
async function expectThumbnail(page, name) {
  const image = page.getByRole("button", { name: `View image of ${name}`, exact: true }).locator("img");
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => element.complete && element.naturalWidth > 0)).toBe(true);
}

function waitForImageRequest(page, method) {
  return page.waitForResponse((response) => response.url().endsWith("/image") && response.request().method() === method);
}

test("a photo is added, seen live by another member, viewed, re-added from recently used and removed", async ({ browser, request, baseURL }) => {
  const databaseUrl = getConfig().databaseUrl;
  expect(databaseUrl, "Entry image E2E requires DATABASE_URL for the local test database").toBeTruthy();
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  const contexts = [];
  const users = [];
  try {
    const owner = await createUser(request, "Image Owner");
    users.push(owner.email);
    const member = await createUser(request, "Image Member");
    users.push(member.email);
    const response = await request.post("/api/lists", {
      headers: { Authorization: `Bearer ${owner.token}` }, data: { name: "Drugstore" }
    });
    expect(response.status()).toBe(201);
    const { list } = await response.json();
    // Membership through the invite flow is covered by sharing.spec.js; seed it directly here.
    await db.query(
      "INSERT INTO list_members (list_id, user_id) SELECT $1, id FROM users WHERE email = $2",
      [list.id, member.email]
    );

    const ownerContext = await createUserContext(browser, baseURL, owner.token);
    contexts.push(ownerContext);
    const memberContext = await createUserContext(browser, baseURL, member.token);
    contexts.push(memberContext);
    const ownerPage = await ownerContext.newPage();
    const memberPage = await memberContext.newPage();
    await ownerPage.goto(`/lists/${list.id}`);
    await memberPage.goto(`/lists/${list.id}`);
    await expect(memberPage.getByText("Drugstore", { exact: true })).toBeVisible();
    // The Vite dev proxy passes the stream's headers on with its first event only, so it may still
    // be connecting here; the server has registered it once the request was made.
    await memberPage.waitForFunction(() => window.__imageStreams.length > 0);

    // Add an entry with a photo from the gallery.
    await ownerPage.getByRole("button", { name: "Add", exact: true }).click();
    const addSheet = ownerPage.getByRole("dialog", { name: "Add Item", exact: true });
    await addSheet.getByRole("textbox", { name: "Add item", exact: true }).fill("Cream");
    await addSheet.getByTestId("entry-image-gallery-input").setInputFiles(FIXTURE);
    await expect(addSheet.getByRole("img", { name: "Image preview" })).toBeVisible();
    const upload = waitForImageRequest(ownerPage, "PUT");
    await addSheet.getByRole("button", { name: "Add Item", exact: true }).click();
    expect((await upload).status()).toBe(200);
    // The backdrop fills the viewport; its centre is covered by the sheet on desktop.
    await ownerPage.getByRole("button", { name: "Close sheet" }).click({ position: { x: 10, y: 10 } });

    await expectThumbnail(ownerPage, "Cream");
    await expectThumbnail(memberPage, "Cream");

    // The full screen viewer shows the photo; checking off there completes the entry.
    await ownerPage.getByRole("button", { name: "View image of Cream", exact: true }).click();
    const viewer = ownerPage.getByRole("dialog", { name: "Cream", exact: true });
    await expect(viewer.getByRole("img", { name: "Image of Cream" })).toBeVisible();
    await viewer.getByRole("button", { name: "Check off", exact: true }).click();
    await expect(viewer).toHaveCount(0);

    // Re-adding from recently used copies the photo to the new entry.
    const recent = ownerPage.getByRole("region", { name: "Recently Used" });
    const recentChip = recent.getByRole("button", { name: "Cream", exact: true });
    await expect(recentChip.locator("img")).toBeVisible();
    await recentChip.click();
    await expectThumbnail(ownerPage, "Cream");
    await expectThumbnail(memberPage, "Cream");

    // Removing the photo happens in the edit sheet, opened from the viewer.
    await ownerPage.getByRole("button", { name: "View image of Cream", exact: true }).click();
    await ownerPage.getByRole("dialog", { name: "Cream", exact: true }).getByRole("button", { name: "Edit", exact: true }).click();
    const editSheet = ownerPage.getByRole("dialog", { name: "Edit Item", exact: true });
    await expect(editSheet.getByRole("img", { name: "Image preview" })).toBeVisible();
    await editSheet.getByRole("button", { name: "Remove image", exact: true }).click();
    const removal = waitForImageRequest(ownerPage, "DELETE");
    await editSheet.getByRole("button", { name: "Save Item", exact: true }).click();
    expect((await removal).status()).toBe(200);

    await expect(ownerPage.getByRole("button", { name: "View image of Cream", exact: true })).toHaveCount(0);
    await expect(memberPage.getByRole("button", { name: "View image of Cream", exact: true })).toHaveCount(0);
    await expect(memberPage.getByRole("button", { name: "Mark Cream done", exact: true })).toBeVisible();
  } finally {
    // Playwright may already have disposed a context on timeout; still clean up database rows.
    await Promise.allSettled(contexts.map((context) => context.close()));
    try {
      // User deletion cascades to this test's lists, entries, photos and memberships.
      await db.query("DELETE FROM users WHERE email = ANY($1::text[])", [users]);
    } finally {
      await db.end();
    }
  }
});
