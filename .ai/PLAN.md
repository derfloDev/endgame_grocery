# Plan

Status: **ready_for_implement** (T-001, T-002, T-003 planned by `start_plan` on 2026-12-17)

Goal: implement the scope in `ROADMAP.md`, one optional photo per list entry plus an Android
share target. Decisions D1–D5 are in `ROADMAP.md`:

- D1: images are stored in PostgreSQL.
- D2: done entries keep their image, and re-adding one from recently used copies the image.
- D3: images can be viewed offline; uploading needs a connection.
- D4: the share target can create a new entry or attach the image to an existing one.
- D5: at most 1 MiB per image, JPEG or WebP.

Mockup: Claude design canvas "Bild pro Eintrag – Mockup". Follow its flow and copy. For layout
and styling, follow the current app: 3-column tile grid, flat sections, recently used shown as
tiles. Where the plan deviates from the mockup, it says so.

## Scope

Three tasks, implemented in order. T-002 and T-003 need T-001; T-003 reuses T-002's helpers.

- **T-001 Backend:** table and column, image endpoints, image fields on entries, copying the
  image when re-adding from history, nginx body size, tests, documentation.
- **T-002 Frontend:** image compression, image API, offline image cache, a thumbnail on the
  tile, a full-screen viewer, the image section in the add/edit sheet, images in recently used,
  i18n, tests, E2E, documentation.
- **T-003 Share target:** manifest `share_target`, the service-worker POST handler, a store for
  pending shares, the `/share` page, an nginx fallback, tests, PWA E2E, documentation.

Out of scope: see `ROADMAP.md`. In particular:

- no binary bodies in the offline queue;
- no `sharp` or other server-side image processing;
- no changes to `/api/v1` or to push notifications;
- no new runtime dependencies in the frontend or backend.

## Shared contracts (used by all tasks)

- **Entry payload:** every entry object returned by REST (`GET`/`POST`/`PATCH` entries, image
  endpoints) and carried in SSE (`entry:created`, `entry:updated`) gains
  `image_updated_at: string | null`, an ISO timestamp. `null` means the entry has no image.
  The value doubles as the image version.
- **Image endpoints** (Bearer auth, list access as for entries):
  - `PUT /api/lists/:id/entries/:entryId/image`
    - Raw body; `Content-Type` is `image/jpeg` or `image/webp`; at most 1 MiB.
    - Returns `200 {entry}`.
  - `GET /api/lists/:id/entries/:entryId/image`
    - Returns the bytes with `Content-Type`, `ETag: "<image_updated_at ms>"`,
      `Cache-Control: private, no-cache` and `X-Content-Type-Options: nosniff`.
    - Answers `304` to a matching `If-None-Match`.
    - Returns `404 entry_image.not_found` when the entry has no image.
  - `DELETE /api/lists/:id/entries/:entryId/image` returns `200 {entry}`. It is idempotent: an
    entry without an image also gets `200`.
- **Error codes:**
  - New codes, registered in `backend/src/errors.js` with DE and EN `errors.<code>` texts:
    - `entry_image.unsupported_type` (415)
    - `entry_image.not_found` (404)
    - `validation.entry_image_required` (400, empty body)
  - Existing codes reused:
    - `request.too_large` (413) for bodies over 1 MiB
    - `request.invalid_value` (400) for an invalid `image_from_entry_id`
    - `entry.not_found` (404)
    - `list.forbidden` (403)
- **Copying an image when creating an entry:** `POST /api/lists/:id/entries` accepts an
  optional `image_from_entry_id` (a UUID). If that entry belongs to the same list and has an
  image, the image is copied to the new entry inside the create transaction. If the source
  entry is gone or has no image, the entry is created without an image and no error is
  returned. Invalid UUID syntax returns `400 request.invalid_value`.
- **History item:** `GET /api/lists/:id/history` items gain:
  - `image_entry_id: string | null`, the id of the done entry the item comes from, but only
    when that entry has an image;
  - `image_updated_at: string | null`.

## Acceptance Criteria

### T-001

- Migration `backend/src/db/migrations/1797500000000_add_entry_images.cjs`:
  - adds `entries.image_updated_at timestamptz NULL`;
  - creates `entry_images` with these columns:
    - `entry_id uuid PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE`
    - `mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/webp'))`
    - `data bytea NOT NULL`
    - `byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 1048576)`
    - `created_at timestamptz NOT NULL DEFAULT now()`
    - `updated_at timestamptz NOT NULL DEFAULT now()`
  - `down` reverses both changes.
- `ENTRY_COLUMNS` and the hand-written `listEntries` SELECT include `image_updated_at`. No entry
  query selects `entry_images.data` except the image GET.
- `PUT` validates the request:
  - The body must be non-empty.
  - `Content-Type` must be `image/jpeg` or `image/webp`.
  - The magic bytes must match the declared type: JPEG is `FF D8 FF`; WebP is `RIFF` at bytes
    0–3 and `WEBP` at bytes 8–11.
  - The body must be at most 1 MiB.
  - A mismatch or another type returns 415. Over 1 MiB returns 413 with JSON
    `request.too_large`.
- `PUT` and `DELETE` run in one transaction. They:
  - upsert or delete the `entry_images` row;
  - set `entries.image_updated_at` to `now()` on upload and to `NULL` on removal, and set
    `updated_at = now()` and `last_updated_by = <user>`;
  - send `entry:updated` with the same payload shape as `updateEntry`;
  - do not enqueue push jobs.
- Deleting an entry, evicting the oldest done entries, clearing history and deleting a list all
  remove the image rows through the cascade.
- History returns `image_entry_id` and `image_updated_at` as defined above. The history order
  and the 20-item limit are unchanged.
- Create with `image_from_entry_id` copies the image as defined above. The open-entry limit, the
  push job and SSE behaviour are unchanged.
- `docker/nginx.conf`: `location /api/` sets `client_max_body_size 2m;`. The nginx config tests
  keep passing and assert the new directive.
- Unit tests with supertest and a fake pool, plus integration tests on real Postgres when
  `TEST_DATABASE_URL` is set, cover:
  - upload, get, 304, delete;
  - 403 for non-members;
  - 404 for an unknown entry and for an entry without an image;
  - 415 for a wrong type and for wrong magic bytes;
  - 413 over 1 MiB;
  - cascade on entry delete and on list delete;
  - the history fields;
  - copy on create, including a source from another list, which is not copied;
  - the SSE event on upload and removal;
  - the migration up and down.
- Docs are updated (Phase 1, step 7). `npm run lint`, `npm run build` and `npm test` pass;
  `npm run test:integration` passes when a test database is available.

### T-002

- **Compression:** `frontend/src/utils/imageCompression.ts` `compressImage(file: Blob): Promise<Blob>`.
  - Decode with `createImageBitmap(file, { imageOrientation: "from-image" })`.
  - Scale so the long edge is at most 1280 px, never upscaling.
  - Draw to a canvas and encode as `image/webp` at quality 0.8. Use `image/jpeg` when the WebP
    output is not WebP.
  - If the result is over 1 MiB, retry at quality 0.6, then 0.4. Still over 1 MiB: throw a typed
    error.
  - Inputs that cannot be decoded throw a typed error; HEIC on Chrome is one example.
  - Re-encoding drops EXIF and GPS data.
- **Image API:** `frontend/src/api/entryImages.ts`.
  - `fetchEntryImage(listId, entryId, version, token)` returns a `Blob`, served from the cache
    when the version matches.
  - `uploadEntryImage(listId, entryId, blob, token)` and `deleteEntryImage(listId, entryId, token)`
    return `{entry}`.
  - They use the shared request core in `api/request.ts` (edge-gate detection, timeouts). A 401
    dispatches `auth:expired` as `client.ts` does.
  - Uploads and deletes are never queued offline. Without a connection they fail fast with the
    offline error.
- **Offline cache:** `api/offlineStore.ts` gains:
  - `deleteCachedResource(key)`;
  - `listCachedResourceKeys(prefix)`.
  - Images are cached under `entryImage:<listId>:<entryId>` as `{ version, type, data: ArrayBuffer }`.
  - Loading a list's entries prunes image keys of that list whose entry is gone or has no
    image.
  - Logout already clears the cache, because the image keys are user-scoped like the other keys.
- **Hook:** `frontend/src/hooks/useEntryImage.ts` returns `{ url, status }`. It creates an object
  URL from the blob, revokes it on change or unmount, and refetches when `image_updated_at`
  changes.
- **Tile:** `EntryTile` takes `onViewImage?(entryId)`.
  - Entries without an image look and behave exactly as today.
  - For an entry with an image, the tile root is a wrapper with two sibling buttons:
    - the existing toggle button, which keeps its `data-testid`, `aria-label`, long press and
      memoisation;
    - a thumbnail button (52×52 px including padding, `aria-label` "View image of {{name}}"),
      placed where the icon is.
  - While the image loads, or if it fails, the icon is shown.
  - Tapping the thumbnail opens the viewer and does not toggle the entry.
- **Viewer:** `components/ImageViewerSheet/ImageViewerSheet.tsx`, lazy in `lazySheets.ts`.
  - A full-screen dialog with focus trap and Esc, as `BottomSheet` does.
  - It shows the image (`object-fit: contain`), name and details, plus a close button and two
    actions:
    - "Check off" or "Reopen", which toggles the entry and closes the viewer;
    - "Edit", which opens the edit sheet.
  - Deviation from the mockup: "Replace" and "Remove" live in the edit sheet, not in the viewer,
    so there is one place for image changes. The uploader line is dropped, because it is not in
    the data.
- **Add/edit sheet:** `components/EntryImagePicker/EntryImagePicker.tsx`, placed in
  `AddItemSheet` below the details field.
  - Label "Image (optional)".
  - Preview with a remove button.
  - Buttons:
    - Camera: hidden `<input type="file" accept="image/*" capture="environment">`.
    - Gallery: hidden `<input type="file" accept="image/*">`.
    - Paste: `navigator.clipboard.read()`. The button is hidden when the API is missing.
  - A `paste` event with an image file on the sheet form also sets the image.
  - The hint "Shrunk before upload; location data is removed." is shown.
  - Offline, the controls are disabled and the hint "Images can be added when you are online."
    is shown.
  - Compression errors show inline messages.
  - Every touch target is at least 44 px.
- **`AddItemSheet` props:**
  - `onAdd` gains a 4th argument `image: EntryImageChange`:
    `{ kind: "keep" } | { kind: "set"; blob: Blob } | { kind: "remove" }`.
  - New prop `initialImage?: { listId; entryId; version }` for edit mode.
  - In add mode, the image resets after a successful submit, like the other fields.
- **Data flow:** `useListEntries`.
  - `addEntry(text, icon, details, image?)` creates the entry as today. If `image.kind === "set"`,
    it uploads once the server id is known, then applies the returned entry.
  - `editEntry(entryId, text, icon, details, image)` sends a `PATCH` only when text, icon or
    details changed, then `PUT` or `DELETE` for the image.
  - A failed upload keeps the entry and shows the error "The image could not be saved."
  - SSE `entry:updated` with a new `image_updated_at` refreshes the tile.
- **Recently used:**
  - `Suggestion` gains `imageEntryId?` and `imageUpdatedAt?`.
  - `RecentlyUsedSection` tiles show the thumbnail, through the same hook with
    `image_entry_id`.
  - `addRecentlyUsedEntry` sends `image_from_entry_id`. This also works when the create is
    queued offline, because the server copies the image when the queue drains.
- **i18n:** all new strings in `en` and `de` with identical key sets, including the
  `errors.<code>` texts for the three new codes.
- **Tests:**
  - Vitest:
    - compression (scaling maths and the quality fallback, with stubbed `createImageBitmap` and
      canvas);
    - `entryImages` API (headers, raw body, no queueing, cache hit, 304 handling);
    - the `offlineStore` additions;
    - `useEntryImage` (revoking the object URL);
    - `EntryTile` (no image: unchanged DOM; with image: thumbnail button opens the viewer and
      does not toggle);
    - `EntryImagePicker` (set, remove, paste, offline disabled);
    - `AddItemSheet` (4th argument);
    - `useListEntries` (upload after create, image-only edit skips `PATCH`);
    - recently used (copy id is sent).
  - Playwright `e2e/entry-images.spec.js` (normal config):
    - add an entry with a gallery image (`setInputFiles` with a small JPEG fixture under
      `e2e/fixtures/`);
    - a second browser context of another member sees the thumbnail live;
    - open the viewer;
    - remove the image in the edit sheet;
    - check off, re-add from recently used, and the image is shown again.
- Docs are updated (Phase 2, step 9). `npm run lint`, `npm run typecheck`, `npm run build`,
  `npm test` and the new E2E spec pass.

### T-003

- **Manifest:** `vite.config.ts`, the manifest section, gains:
  ```js
  share_target: {
    action: "/share-target",
    method: "POST",
    enctype: "multipart/form-data",
    params: { title: "title", text: "text", url: "url",
              files: [{ name: "image", accept: ["image/*"] }] }
  }
  ```
  `src/vite-config.test.ts` asserts it.
- **Pending share store:** `frontend/src/shareTarget/pendingShareStore.js`, plain JS so the
  service worker and the app can both import it.
  - IndexedDB database `endgame-grocery-share`, store `pending`, single key `latest`.
  - The value is `{ image: Blob | null, title, text, url, receivedAt }`.
  - It exports `savePendingShare`, `readPendingShare` and `clearPendingShare`.
  - `readPendingShare` treats an entry older than 24 h as absent and deletes it.
  - `logout` in `AuthContext` also calls `clearPendingShare()`.
- **Service worker handler:** `frontend/src/sw/shareTargetHandler.js`
  `createShareTargetHandler({ savePendingShare })`.
  - Reads `request.formData()` and takes the first `image` entry that is a `File` whose type
    starts with `image/`.
  - Saves it with the trimmed text fields.
  - Returns `Response.redirect("/share", 303)`.
  - When the form has no image or reading fails, it still redirects to `/share`, which shows the
    empty state.
  - `service-worker.js` registers it with
    `registerRoute(({ url }) => url.pathname === "/share-target", handler, "POST")`.
  - Navigations, precache and push are unchanged.
- **nginx fallback:** `docker/nginx.conf` gets `location = /share-target { return 303 /share; }`.
  This block has `Cache-Control "no-store"` and includes `security-headers.conf`, following the
  pattern of the other locations. It is covered by the nginx config tests.
- **Route:** `/share` is a route inside `ProtectedLayout`. A signed-out user goes to `/login`
  and returns to `/share` after login. The pending share survives this because it is stored in
  IndexedDB.
- **Share page:** `pages/SharePage/SharePage.tsx`, the mockup's screen 5.
  - **No pending share:** empty state "No shared image found." with a link to the overview.
  - **Preview:** the image after `compressImage`, with the line "Shrunk and saved without
    location data."
  - **"Save as" toggle:** "New entry" or "Attach to entry".
  - **List chips:** from `fetchLists`. The only list, or else the first list, is preselected.
  - **New entry:**
    - The entry text is required and starts empty, with the placeholder "What is in the image?".
    - Details are prefilled from the shared `text`, else `title`, else `url`, trimmed, and stay
      editable. Label: "Details (from the message)".
  - **Attach to entry:**
    - A radio list of the selected list's open entries.
    - Entries that already have an image are marked "replaces image".
    - With no open entries, the hint "No open entries in this list." is shown and the mode is
      disabled.
  - **Submit** requires a connection; offline, the button is disabled with a hint and the
    pending share is kept.
    - New entry: create, then upload. Attach: upload.
    - On success: clear the pending share and navigate to `/lists/:id`.
    - If the upload fails after the create, the entry stays and an error is shown. The pending
      share is kept so the user can attach it again.
  - **Cancel** clears the pending share and navigates to `/`.
- **i18n:** EN and DE for all new strings.
- **Tests:**
  - Vitest:
    - `shareTargetHandler.test.js` (image saved and 303 to `/share`; no image still redirects;
      a non-image file is ignored);
    - `pendingShareStore` (24 h expiry; clear), with an injected or stubbed IndexedDB as in
      `offlineStore.test.ts`, no new dev dependency;
    - `service-worker.test.js` (POST route registered);
    - `SharePage` (empty state, prefill, new entry flow, attach flow, offline disabled, cancel
      clears).
  - Playwright `e2e/share-target.spec.js`, added to `playwright.pwa.config.js` `testMatch`
    (production build with an active service worker; API mocked with `page.route` like the
    existing PWA specs):
    - wait for the service worker;
    - submit a multipart form to `/share-target` with an image (a page-injected form, which
      makes a navigation POST through the service worker);
    - expect `/share` with the preview;
    - save as a new entry, and expect the create and upload requests and the navigation to the
      list.
- Docs are updated (Phase 3, step 7). Lint, typecheck, build, tests and the PWA E2E suite pass.
  Checking a real installed PWA on Android remains a manual step after deployment and is noted
  in HANDOFF.

## Implementation Phases

### Phase 1 — T-001: backend storage and endpoints

Files to change:
- `backend/src/db/migrations/1797500000000_add_entry_images.cjs` (new)
- `backend/src/services/entryService.js`
- `backend/src/services/entryImageService.js` (new)
- `backend/src/routes/entries.js`
- `backend/src/routes/history.js`
- `backend/src/errors.js`
- `docker/nginx.conf`
- Tests:
  - `backend/src/entryImages.test.js` (new)
  - `backend/src/entries.test.js`
  - `backend/src/history.test.js`
  - `backend/src/integration/entryImages.test.js` (new)
  - `backend/src/integration/migrations.test.js`
  - `backend/src/db/migrations.test.js`, if it lists migrations
  - `backend/src/nginxCaching.test.js` and/or `backend/src/containerHardening.test.js`
  - `backend/src/jsdoc.test.js`, if new exported functions must be listed
- `frontend/src/locales/en/translation.json` and `frontend/src/locales/de/translation.json`
  (`errors.<code>` for the new codes, which the frontend error-code test requires)
- Documentation:
  - `docs/DEVELOPMENT.md`
  - `docs/SETUP.md`

Steps:
1. **Tests first:** write the unit and integration tests listed in the acceptance criteria and
   confirm that they fail. Extend the column regex in `entries.test.js` (`:56`) to
   `image_updated_at`.
2. **Migration:** follow the style of `1779979000000_add_last_updated_by_to_entries.cjs`
   (`.cjs`, `up`/`down`, `module.exports`).
3. **Entry columns:**
   - Add `image_updated_at` to `ENTRY_COLUMNS` (`entryService.js:8`) and to the `listEntries`
     SELECT (`:61-75`, with the `e.` prefix).
   - `createEntry` reads `image_from_entry_id`. In the existing transaction, after the INSERT:
     ```sql
     INSERT INTO entry_images (entry_id, mime_type, data, byte_size)
     SELECT $new, i.mime_type, i.data, i.byte_size
     FROM entry_images i JOIN entries e ON e.id = i.entry_id
     WHERE i.entry_id = $src AND e.list_id = $list
     ```
   - If a row was inserted, set `image_updated_at = now()` on the new entry before the final
     `RETURNING`/SELECT, so the response and the SSE payload carry it.
   - The route validates the UUID with the same check as `validateUuid.js` and returns
     `request.invalid_value` when it is invalid.
4. **Image service:** `entryImageService.js` exports these functions, which return the same
   status-object style as `entryService` (`ok` / `forbidden` / `not_found` / `no_image`):
   - `putEntryImage(context, { entryId, mimeType, data })`
   - `getEntryImage(context, { entryId })`, which returns `{ mimeType, data, imageUpdatedAt }`
   - `deleteEntryImage(context, { entryId })`

   Access is checked with `ensureListAccess`. The entry must belong to `listId`. `entry:updated`
   is broadcast with the entry from `RETURNING ENTRY_COLUMNS`. Export or reuse the private
   `broadcast` helper instead of duplicating it. Add JSDoc to every export.
5. **Routes** (`routes/entries.js`):
   - `router.put("/:entryId/image", express.raw({ type: ["image/jpeg", "image/webp"], limit: "1mb" }), …)`
   - `router.get("/:entryId/image", …)`
   - `router.delete("/:entryId/image", …)`

   Express 5 leaves `req.body` undefined for other content types: return 415. An empty Buffer
   returns 400 `validation.entry_image_required`. Check the magic bytes in a small exported
   helper `detectImageType(buffer)` that unit tests can call. The GET handler handles ETag and
   `If-None-Match` and sets the headers from the shared contracts. Register the new codes in
   `errors.js`.
6. **History** (`routes/history.js:38-57`):
   - Select `id` and `image_updated_at` inside the `DISTINCT ON` subquery.
   - Map each row to `image_entry_id: image_updated_at ? id : null` and `image_updated_at`.
   - Keep `text`, `icon` and `details` unchanged.
7. **nginx and docs:**
   - `client_max_body_size 2m;` in `location /api/`.
   - `docs/DEVELOPMENT.md`:
     - "Lists and entries" (`:333`): image endpoints, the 1 MiB limit, allowed types,
       `image_updated_at`, `image_from_entry_id`, the history fields, the cascade;
     - "Live updates (SSE)" (`:363`): image changes send `entry:updated`;
     - "Error handling…" (`:391`): the new codes and 413.
   - `docs/SETUP.md`:
     - "Production nginx behavior" (`:147`): the 2 MiB body limit;
     - "Docker Deployment" (`:21`): images are stored in PostgreSQL, so the `postgres_data`
       volume and database dumps grow by about 0.1–1 MiB per image.
8. **Validate:** `npm run lint`, `npm run build`, `npm test`, and `npm run test:integration`
   with `TEST_DATABASE_URL`, plus `git diff --check`.

Suggested commit message:
`feat(entries): store one photo per list entry and keep it when re-adding from recently used`

### Phase 2 — T-002: attach, show and view images

Files to change:
- `frontend/src/types.ts` (`Entry.image_updated_at`, `Suggestion.imageEntryId`/`imageUpdatedAt`,
  `EntryImageChange`)
- `frontend/src/api/request.ts`: factor a response-level core out of `requestJson` that keeps
  edge-gate detection and timeouts and leaves the JSON parsing to the caller; `requestJson`
  keeps its behaviour.
- `frontend/src/api/entryImages.ts` (new)
- `frontend/src/api/offlineStore.ts`
- `frontend/src/api/entries.ts` (the `image_from_entry_id` payload)
- `frontend/src/api/history.ts` (map the new history fields)
- `frontend/src/utils/imageCompression.ts` (new)
- `frontend/src/hooks/useEntryImage.ts` (new)
- `frontend/src/components/EntryTile/EntryTile.tsx` and `EntryTile.module.css`
- `frontend/src/components/EntryImagePicker/` (new: tsx, css)
- `frontend/src/components/ImageViewerSheet/` (new: tsx, css)
- `frontend/src/components/AddItemSheet/AddItemSheet.tsx`
- `frontend/src/components/RecentlyUsedSection/`
- `frontend/src/pages/ListDetailPage/ListDetailPage.tsx`
- `frontend/src/pages/ListDetailPage/lazySheets.ts`
- `frontend/src/pages/ListDetailPage/useListEntries.ts`
- `frontend/src/pages/ListDetailPage/useListDetailData.ts`
- `frontend/src/pages/ListDetailPage/useRecentlyUsed.ts`
- `frontend/src/pages/recentlyUsedState.ts`
- `frontend/src/locales/en/translation.json` and `frontend/src/locales/de/translation.json`
- Tests next to each changed or new module (see the acceptance criteria), plus
  `e2e/entry-images.spec.js` and `e2e/fixtures/` (a small JPEG)
- Documentation:
  - `README.md`
  - `docs/DEVELOPMENT.md`

Steps:
1. **Tests first** for each module in the acceptance criteria. Confirm that they fail.
2. **Types and API:** extend the types, factor the request core, add `entryImages.ts` and the
   `offlineStore` helpers, and map the history fields.
3. **Compression:**
   - Add `imageCompression.ts` with typed errors (`ImageTooLargeError`,
     `ImageDecodeError`).
   - Use `OffscreenCanvas` when available, else a DOM canvas.
   - Never upscale.
4. **Hook:** add `useEntryImage` with object-URL lifecycle and a cache-first fetch. Fetch only
   when the tile is rendered.
5. **Tile:**
   - Restructure the tile only for entries with an image (wrapper plus two sibling buttons,
     since buttons may not nest).
   - Keep `memo` and the stable-handler contract.
   - Wire `onViewImage` from `ListDetailPage` into the new viewer state.
6. **Viewer:** add `ImageViewerSheet` (lazy) with the toggle and edit actions.
7. **Picker and sheet:**
   - `EntryImagePicker` holds a `Blob` for a new image and a cached URL for an existing one.
   - Extend `AddItemSheet` (4th `onAdd` argument, `initialImage`, reset after an add) and keep
     its existing tests green.
   - Wire add and edit in `ListDetailPage` and `useListEntries`. Use the offline state from
     `api/connectivity.ts` (`getIsOnline` / `subscribe`) to disable the picker.
8. **Recently used:**
   - Carry `imageEntryId` and `imageUpdatedAt` through `recentlyUsedState`, `useRecentlyUsed`
     and `RecentlyUsedSection`.
   - Pass `image_from_entry_id` in `addRecentlyUsedEntry` (`useListDetailData.ts:213`) and in
     `createEntry`.
   - Make sure the `tempId` and queue paths keep the field.
9. **i18n and docs:**
   - Strings in EN and DE.
   - `README.md` Features: a bullet for "Photos for items".
   - `docs/DEVELOPMENT.md`:
     - "List detail hooks" (`:248`): the image upload flow;
     - "Offline and sync" (`:377`): images are cached in IndexedDB and pruned, uploads need a
       connection and are never queued, and re-adding from recently used copies the image on
       the server, also from the queue;
     - "Localization and UI" (`:399`): the image picker and viewer;
     - "E2E Tests" (`:212`): the new spec.
10. **Validate:** `npm run lint`, `npm run typecheck`, `npm run build`, `npm test`,
    `npm run e2e -- e2e/entry-images.spec.js --trace off`, and `git diff --check`.

Suggested commit message:
`feat(entries): add a photo to an item from the camera, gallery or clipboard and view it full screen`

### Phase 3 — T-003: Android share target

Files to change:
- `frontend/vite.config.ts` and `frontend/src/vite-config.test.ts`
- `frontend/src/shareTarget/pendingShareStore.js` (new, plus test)
- `frontend/src/sw/shareTargetHandler.js` (new, plus test)
- `frontend/src/sw/service-worker.js` and `frontend/src/sw/service-worker.test.js`
- `frontend/src/pages/SharePage/` (new: tsx, css, test)
- `frontend/src/App.tsx`
- `frontend/src/context/AuthContext.tsx` (clear the pending share on logout)
- `frontend/src/locales/en/translation.json` and `frontend/src/locales/de/translation.json`
- `docker/nginx.conf`, with `backend/src/nginxCaching.test.js` and/or
  `backend/src/containerHardening.test.js`
- `e2e/share-target.spec.js` (new) and `playwright.pwa.config.js` (`testMatch`)
- Documentation:
  - `README.md`
  - `docs/DEVELOPMENT.md`
  - `docs/SETUP.md`

Steps:
1. **Tests first:** the handler, store, service-worker registration, manifest, `SharePage` and
   nginx tests. Confirm that they fail.
2. **Store and handler:** implement both. Keep the service-worker import of the store free of
   app-only code, because the service worker is built by `injectManifest` from `src/sw`, and
   check that the build bundles the import.
3. **Service worker and manifest:** register the POST route and add `share_target`.
4. **Share page and route:**
   - Build `SharePage` from the existing UI parts (`TopBar`, `EmptyState`, sheet/input styles,
     chips) and reuse `compressImage` and `uploadEntryImage`.
   - Add the route to `App.tsx` inside `ProtectedLayout`.
5. **Logout:** clear the pending share in `AuthContext.logout`.
6. **nginx:** add the `/share-target` fallback location.
7. **Docs:**
   - `README.md` Features: "Share a photo from another Android app into a list (installed app,
     Android only)".
   - `docs/DEVELOPMENT.md`:
     - "Cold-load assets…" / service-worker section (`:89`–`:97`): the POST share-target
       route and the pending-share IndexedDB store;
     - "Playwright PWA regression" (`:184`): the new spec.
   - `docs/SETUP.md`:
     - "Production nginx behavior" (`:147`): the `/share-target` fallback;
     - "Cloudflare and reverse proxy" (`:161`): a shared POST is answered by the service worker
       and never reaches the origin while the app is installed; without the service worker it
       hits the fallback; nothing extra needs to be public;
     - note that it is Android only and needs the installed PWA.
8. **Validate:** `npm run lint`, `npm run typecheck`, `npm run build`, `npm test`,
   `npx playwright test --config playwright.pwa.config.js --trace off`, and `git diff --check`.

Suggested commit message:
`feat(pwa): share a photo from another Android app straight into a list`

## Risks and notes

- **Database growth:** worst case per list is 1,000 open plus 200 done entries at 1 MiB each.
  Typical images are 100–300 KB after compression. Re-adding copies the bytes; a
  content-addressed dedupe is a possible follow-up, not part of this cycle.
- **Many thumbnails:** a tile downloads the full image once per version and then serves it from
  IndexedDB. If this turns out to be slow on large lists, a client-generated thumbnail variant
  is the follow-up. No server-side processing is planned.
- **Global `express.json()`** only parses `application/json`, so raw image bodies reach
  `express.raw` on the route untouched. Do not raise the global JSON limit.
- **HEIC** (from some Android cameras or iPhone shares) may not decode in Chrome. In that case
  the user sees the decode error message. Sharing from messengers usually delivers JPEG.
- **Clipboard read** needs a user gesture and may ask for permission. If it is denied, show the
  hint to use Gallery and do not fail silently.
- **`Permissions-Policy: camera=()`** does not block `<input capture>`, which opens the system
  camera app. Confirm this manually on a device, and do not relax the policy.
- **Share target only works for the installed PWA on Android Chromium browsers.** Real-device
  checks are manual and are recorded in HANDOFF.

## Validation
- `npm run lint`
- `npm run typecheck`
- `npm run build`
- `npm test`
- `npm run test:integration` (with `TEST_DATABASE_URL`)
- `npm run e2e -- e2e/entry-images.spec.js --trace off`
- `npx playwright test --config playwright.pwa.config.js --trace off`
- `git diff --check`
