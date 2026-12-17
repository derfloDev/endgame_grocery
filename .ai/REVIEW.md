# Review Log

Shared review log for the current cycle. Append a new task section when review starts for a new task. Within a task, append a new review round instead of replacing prior history.

## Task: T-001

### Review Round 1

Status: **changes_requested**

Reviewed: 2026-12-17

#### Findings
1. **minor — required fix** — `docker/nginx.conf:79-80`, `docs/SETUP.md` ("Production nginx behavior"): the stated reason for `client_max_body_size 2m` is wrong. nginx's default `1m` only rejects bodies larger than 1 MiB, so it would not cut off a 1 MiB image. The real reason is that bodies just over 1 MiB reach the backend and get the JSON `413 request.too_large` instead of nginx's HTML `413`. Above 2 MiB, nginx still answers with HTML, which the docs must say so that T-002 does not rely on a JSON body for every 413. Required because documentation accuracy is part of the task (AGENTS.md).
2. **nit** — `backend/src/routes/entries.js` (ETag) / `services/entryImageService.js`: node-postgres returns `timestamptz` as a JS `Date` with millisecond precision, so two uploads within the same millisecond share one `image_updated_at`/ETag. This does not happen in real use; no fix required.
3. **nit** — `backend/src/routes/entries.js` (PUT): a request without `Content-Length` and without `Transfer-Encoding` gets `415` instead of `400`, because `req.is()` returns `null` when there is no body. Browsers send `Content-Length: 0` for an empty Blob; no fix required.
4. **nit** — `backend/src/routes/entries.js` (PUT): the raw body (up to 1 MiB) is read before the list access check, so a signed-in non-member can make the server buffer it before getting the `403`. Nothing leaks; no fix required.

#### Verification
##### Steps
- Compared the diff with `.ai/PLAN.md` (T-001 acceptance criteria, shared contracts, Phase 1); an independent read-only review of the diff looked at correctness, security, transactions, Express 5 body parsing and docs.
- `npm run lint` (0 errors; the existing AuthContext.tsx warning), `npm run build`, `npm run typecheck`, `npm test` (985 frontend + 453 backend), `npm run test:integration` against local PostgreSQL 16 (74, including the 8 new entry image tests), `git diff --check`: all pass.
- Manual test against a running backend with a migrated database and real JPEG/WebP/PNG files (curl):
  - upload JPEG → `200` with `image_updated_at`;
  - GET → bytes identical, `Content-Type`, ETag, `private, no-cache`, `nosniff`;
  - `If-None-Match` → `304`;
  - stranger → `403`;
  - PNG → `415`; PNG declared as JPEG → `415`;
  - JPEG with a `charset` parameter → `200`;
  - empty body → `400`;
  - 2 MB → JSON `413`;
  - WebP replace → new version;
  - done → history has `image_entry_id`; re-add with `image_from_entry_id` → new entry with image;
  - DELETE twice → `200`/`200`, then GET → `404 entry_image.not_found`;
  - malformed `image_from_entry_id` → `400`;
  - the SSE stream received `entry:updated` with the new image version on upload.
##### Findings
- Behaviour matches the plan; only the documentation finding 1 needs a change.
##### Risks
- `nginx -t` was not run locally (no Docker daemon); the Dockerfile runs it in CI.
- Removing an image by clearing a history item (`DELETE /history`) has no dedicated test. The FK cascade covers it, and entry delete, list delete and eviction are tested.

#### Open Questions
- None.

#### Verdict
`FAIL` (one required documentation fix)

### Review Round 2

Status: **ready_to_commit**

Reviewed: 2026-12-17

#### Findings
- Finding 1 of round 1 is fixed: `docker/nginx.conf` and `docs/SETUP.md` now give the correct reason for the 2 MiB limit and say that nginx answers bodies over 2 MiB with an HTML `413`; `docs/DEVELOPMENT.md` says the same. The diff changes only the comment and the docs.
- Nits 2–4 of round 1 stay open by design (not required).

#### Verification
##### Steps
- Read the rework diff (`docker/nginx.conf`, `docs/SETUP.md`, `docs/DEVELOPMENT.md`).
- `npm test` (backend 453), `npm run lint` (0 errors), `git diff --check`: pass. The `client_max_body_size 2m;` directive is unchanged, and the nginx test still asserts it.
##### Findings
- None.
##### Risks
- As in round 1: `nginx -t` only runs in CI.

#### Open Questions
- None.

#### Verdict
`PASS_WITH_NOTES`


## Task: T-002

### Review Round 1

Status: **changes_requested**

Reviewed: 2026-12-17

#### Findings
1. **major — required fix** — `frontend/src/components/AddItemSheet/AddItemSheet.tsx` (submit), `components/EntryImagePicker/EntryImagePicker.tsx` (`handleImage`): submitting is possible while a photo is still being compressed. The entry is saved without the photo, and when compression finishes the photo lands on the reset add sheet, so the next item gets it. The reverse also happens: a photo picked while `onAdd` is still uploading is wiped by the reset after it resolves. Fix: the sheet must not submit while the picker is busy, and the picker must not accept a photo while the sheet is submitting.
2. **major — required fix** — `frontend/src/api/entryImages.ts` (upload and download): both use the default 10 s request deadline, which also covers the body transfer. A 1 MiB upload on a weak in-store uplink, or many full-size thumbnail downloads at once, time out and report `network-error`, which can flip the app into its offline state. Fix: a longer deadline for photo transfers, and a cap on concurrent downloads.
3. **minor — required fix** — `AddItemSheet.tsx` (autocomplete quick add): tapping a suggestion sends the picked photo along, so it ends up on whichever chip was tapped. Pass `keep` there.
4. **minor — required fix** — `ImageViewerSheet` / `ListDetailPage.tsx`: if another member removes the photo while the viewer is open, the spinner never stops. Close the viewer when the entry has no photo any more.
5. **minor** — `ImageViewerSheet.tsx`: after "Check off" the tile unmounts and focus falls back to `body`. Not required.
6. **minor — required fix** — `EntryImagePicker.tsx`: the remove button only exists while the preview has loaded, so a stored photo that fails to load cannot be removed.
7. **minor — required fix** — `useListEntries.ts`: every photo failure shows the generic "The image could not be saved."; the specific `errors.entry_image.*` and `request.too_large` texts are never shown. Carry the API code through.
8. **minor — required fix** — `entryImages.ts`: a slow download of an old version can overwrite a newer cached version, and tile, viewer and recently used chip download the same photo separately. Fix: never cache over a newer version; share in-flight downloads.
9. **minor — required fix** — `useListEntries.ts` (`editEntry`): a photo change on an entry whose create is still queued (`temp-` id) sends the photo to the temporary id and gets `404`. Report the photo as not saved instead.
10. **nit** — `entryImages.ts`: the `304` branch is defensive only (no `If-None-Match` is sent; the browser cache revalidates by itself). Not required.
11. **nit** — `useIsOffline.ts`: an edge-gate state counts as offline, so the picker shows the offline hint behind a gate. Fix with the rework.
12. **nit** — `EntryImagePicker.tsx`: hard-coded label id (use `useId`); the preview URL was created in `useMemo` (already moved to an effect during review).

#### Verification
##### Steps
- Compared the diff with `.ai/PLAN.md` (T-002 acceptance criteria); an independent read-only review covered correctness, offline, accessibility, security, tests and docs. It ran 292 targeted unit tests (pass) and confirmed that no existing assertion was weakened.
- Exploratory check with Playwright on a Pixel 7 viewport against the dev servers and a real database:
  - an EXIF-rotated JPEG (orientation 6, GPS tag) is stored as an upright WebP without an EXIF or GPS segment;
  - after going offline, a seen thumbnail loads from IndexedDB, and in the edit sheet Camera and Remove are disabled with the offline hint;
  - screenshots of the add sheet, tile, viewer and recently used chip match the app's design.
##### Findings
- Findings 1–4 and 6–9 need a change; 5, 10 and 12 (the label id) are optional.
##### Risks
- Real Android camera capture and clipboard reading cannot be tested here.

#### Open Questions
- None.

#### Verdict
`FAIL` (two major and six minor required fixes)

### Review Round 2

Status: **ready_to_commit**

Reviewed: 2026-12-17

#### Findings
- Findings 1–4, 6–9 (required) are fixed, each with a test that failed before the fix:
  - 1: `AddItemSheet` disables submit while `EntryImagePicker` reports `onBusyChange(true)`, guards `handleSubmit` against re-entry, and passes `disabled` to the picker while `onAdd` runs (buttons, inputs and the document paste listener are locked).
  - 2: `IMAGE_TRANSFER_TIMEOUT_MS` (60 s) for PUT, DELETE and GET; a 15 s transfer succeeds under fake timers. Downloads are capped at `MAX_CONCURRENT_IMAGE_DOWNLOADS` (4) with a slot hand-off queue and shared per key and version.
  - 3: quick add sends `{ kind: "keep" }`; the picked photo stays in the sheet.
  - 4: `viewingEntry` requires `image_updated_at`; the viewer id is cleared once the entry or photo is gone, so a later photo does not reopen it.
  - 6: a stored photo with load status `error` shows "The image could not be loaded." with Remove.
  - 7: an `EntryImageSaveError` whose cause is an `ApiError` with a code is a `request` error with that code (DE/EN texts exist for `entry_image.*` and `request.too_large`).
  - 8: the cache write re-reads and skips when the cached version is newer.
  - 9: `saveEntryImage` reports `EntryImageSaveError` for `temp-` ids without a request.
- Optional 11 and 12 are fixed as well (`getReachability() === "offline"`; `useId`).
- Open notes, not required: 5 (focus after check off falls back to `body`), 10 (defensive 304 branch).
- No existing assertion was weakened; the new tests only add cases. `docs/DEVELOPMENT.md` describes the timeout, the download cap and sharing, the specific error texts, the quick-add behaviour, the broken-photo Remove and the self-closing viewer.

#### Verification
##### Steps
- npm run lint PASS (existing `AuthContext.tsx` warning), typecheck PASS, build PASS, npm test PASS (1089 frontend + 453 backend).
- E2E `entry-images.spec.js` with `lists.spec.js` PASS (6) against the dev servers and a real database; git diff --check PASS.
##### Findings
- None new.
##### Risks
- Real Android camera capture and clipboard reading still cannot be tested here.

#### Open Questions
- None.

#### Verdict
`PASS_WITH_NOTES` (notes 5 and 10)

## Task: T-003

### Review Round 1

Status: **changes_requested**

Reviewed: 2026-12-17

#### Findings
1. **minor — required fix** — `frontend/src/pages/SharePage/SharePage.tsx` (list change in attach mode): switching lists keeps the selected `entryId` until the new list's entries arrive, and keeps it if that request fails. Saving in that window uploads to an entry of the other list (404). Reset the selection when the list changes, and only allow saving for an entry of the shown list.
2. **minor — required fix** — `docker/nginx.conf` (`location = /share-target`): nginx checks `client_max_body_size` (default 1m in this location) before `return` runs, so a multi-megabyte camera photo shared before the worker is active gets nginx's HTML 413 instead of the 303 to `/share` that SETUP.md promises. Set `client_max_body_size 0;` there (the body is discarded) and test it.
3. **nit** — `frontend/src/shareTarget/pendingShareStore.js`: when a readwrite request fails, the transaction promise rejects unobserved (unhandled rejection). Observe both.
4. **nit** — `SharePage.tsx`: when a list has no open entries, only the shown mode falls back to "New entry"; the stored mode stays "attach" and jumps back after a list change, hiding the typed text.
5. **nit (a11y)** — `SharePage.tsx`: each `fieldset`/`legend` also wraps a `role="radiogroup"` with the same name (announced twice); the "No open entries" hint is not linked to the disabled radio.

#### Verification
##### Steps
- Compared the diff with `.ai/PLAN.md` T-003; an independent read-only review covered correctness, the worker route and redirect, the IndexedDB store, nginx phases, accessibility, i18n parity, docs, and confirmed no existing assertion was weakened (targeted suites: 56 tests pass).
- Implementation evidence: lint, typecheck, build, npm test (1117 + 454), PWA E2E suite (10) pass.
##### Findings
- 1 and 2 need a change; 3–5 are cheap and fixed with the rework.
##### Risks
- A real Android share sheet into the installed app is a manual check after deployment.

#### Open Questions
- None.

#### Verdict
`FAIL` (two minor required fixes)

### Review Round 2

Status: **ready_to_commit**

Reviewed: 2026-12-17

#### Findings
- 1 fixed: a list change clears the selected entry, and saving in attach mode requires the entry to be among the shown list's open entries (test: switching lists while the next list loads keeps Save disabled).
- 2 resolved by documentation instead of `client_max_body_size 0`: that change would also require narrowing the existing assertion "does not raise the body limit for the static app" in `backend/src/nginxCaching.test.js`, which needs human approval. The case is rare (Android offers the share target only for the installed app, which needs an active worker). SETUP.md and DEVELOPMENT.md now say that a photo over 1 MiB gets nginx's `413` page in this fallback. **Proposed follow-up for human approval:** add `client_max_body_size 0;` to `location = /share-target` and exclude that location in the body-limit test.
- 3 fixed: the request and the transaction are awaited together (test: a failing write rejects once, with no unhandled rejection).
- 4 fixed: a list without open entries also resets the stored mode to "New entry" (test).
- 5 fixed: the extra `role="radiogroup"` wrappers are gone (fieldset + legend name each group once), and the disabled "Attach to entry" radio points to the hint with `aria-describedby` (test). Tests written in this task that queried `radiogroup` now query `group`; their assertions are unchanged.
- No committed assertion was weakened: `git diff HEAD -- '*.test.*' '*.spec.*'` only adds lines to existing test files.

#### Verification
##### Steps
- npm run lint PASS (existing `AuthContext.tsx` warning), typecheck PASS, build PASS, npm test PASS (1121 frontend + 454 backend), PWA E2E suite PASS (10, incl. `share-target.spec.js`), git diff --check PASS.
##### Findings
- None new.
##### Risks
- Sharing from a real Android share sheet into the installed app is a manual check after deployment.

#### Open Questions
- Whether to apply the proposed nginx follow-up for finding 2.

#### Verdict
`PASS_WITH_NOTES` (finding 2 documented, nginx change proposed for approval)

### Follow-up after cycle close (finding 2, approved by the user)

- `location = /share-target` now sets `client_max_body_size 0;`. The body-limit test in `backend/src/nginxCaching.test.js` excludes that location, as proposed in round 2, and the share-target test asserts the directive and that the location does not proxy.
- Checked against a real nginx 1.24 with the repository config: a 5 MB multipart POST to `/share-target` gets `303` with `Location: /share`, `Cache-Control: no-store` and the security headers (without the line: `413`); a 5 MB POST to a static path still gets `413`; no request body is kept in the temp directory.
- The `/share` empty state now asks to share the photo again (EN/DE), because the photo cannot be kept in that case.
