# HANDOFF

Append-only role handoff log. Each role adds one entry when its step is complete.

## Entry Template

Each entry uses this exact structure. Omit fields marked as role-specific when they do not apply.

---

### <TASK_ID> — <ROLE> — <YYYY-MM-DDTHH:MM:SSZ>

| Field | Value |
|-------|-------|
| Agent | claude \| codex |
| Summary | One-sentence description of work done |
| Files Changed | Comma-separated list of changed files |
| Validation | Commands run and outcomes (implement only) |
| Commit | `<hash> <conventional commit message>` (implement only) |
| Verdict | PASS \| PASS_WITH_NOTES \| FAIL (review only) |
| Blocking Findings | Numbered list or "none" (review only) |
| Next Role | plan \| implement \| review \| none |

---

### T-001, T-002, T-003 — plan — 2026-12-17T14:44:58Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | start_plan: planned one optional photo per list entry (D1 PostgreSQL storage, D2 image kept on done and copied when re-adding from recently used, D3 offline viewing only, D4 share target with new entry or attach): T-001 backend table, endpoints, history copy and nginx body size; T-002 frontend compression, cache, tile thumbnail, viewer and add/edit picker; T-003 Android Web Share Target with service-worker handler and `/share` page; each with tests first and documentation scope. |
| Files Changed | ROADMAP.md, .ai/PLAN.md, .ai/TASKS.md, .ai/HANDOFF.md, .ai/REVIEW.md |
| Next Role | implement |

---

### T-001 — implement — 2026-12-17T14:55:11Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | next_task: added entry image storage (`entry_images` + `entries.image_updated_at`), `PUT/GET/DELETE /api/lists/:id/entries/:entryId/image` with type/signature/size checks, ETag and `entry:updated` events, history `image_entry_id`/`image_updated_at`, image copy via `image_from_entry_id` on create, nginx `client_max_body_size 2m`, new error codes with DE/EN texts, tests first and docs. |
| Files Changed | backend/src/db/migrations/1797500000000_add_entry_images.cjs, backend/src/services/entryImageService.js, backend/src/services/entryService.js, backend/src/routes/entries.js, backend/src/routes/history.js, backend/src/errors.js, docker/nginx.conf, backend/src/entryImages.test.js, backend/src/integration/entryImages.test.js, backend/src/entries.test.js, backend/src/history.test.js, backend/src/db/migrations.test.js, backend/src/nginxCaching.test.js, backend/src/jsdoc.test.js, backend/src/integration/credentials.test.js, frontend/src/locales/en/translation.json, frontend/src/locales/de/translation.json, docs/DEVELOPMENT.md, docs/SETUP.md, .ai/TASKS.md, .ai/HANDOFF.md |
| Validation | Tests written first; before implementation npm test failed only in the new/changed suites (migrations, entry routes column list, entryImages, history, nginx request bodies). Final: npm run lint PASS (existing AuthContext.tsx Fast Refresh warning), npm run build PASS, npm run typecheck PASS, npm test PASS (985 frontend + 453 backend), npm run test:integration PASS (74, local PostgreSQL 16 via TEST_DATABASE_URL), git diff --check PASS. Not in the plan: `integration/credentials.test.js` rolled back a fixed 2 migrations to reach the hash migration; the new migration broke that, so it now counts the migrations from the hash migration on (no assertion changed). `nginx -t` not run locally (no Docker daemon); the Dockerfile runs it in CI. |
| Commit | `feat(entries): store one photo per list entry and keep it when re-adding from recently used` |
| Next Role | review |

---

### T-001 — review — 2026-12-17T15:05:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | next_task review round 1: the implementation matches the plan and every automated and manual check passes, but the nginx comment and SETUP.md give the wrong reason for `client_max_body_size 2m` (and wrongly imply a JSON 413 above 2 MiB). |
| Files Changed | .ai/REVIEW.md, .ai/TASKS.md, .ai/HANDOFF.md |
| Verdict | FAIL |
| Blocking Findings | 1. docker/nginx.conf:79-80 and docs/SETUP.md "Production nginx behavior": correct the reason for the 2 MiB body limit and state that nginx answers bodies over 2 MiB with an HTML 413 |
| Next Role | implement |

---

### T-001 — implement — 2026-12-17T15:08:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | rework_task: corrected the reason for `client_max_body_size 2m` in the nginx comment, SETUP.md and DEVELOPMENT.md (JSON 413 from the backend for bodies just over 1 MiB, nginx's HTML 413 above 2 MiB); no behaviour change. |
| Files Changed | docker/nginx.conf, docs/SETUP.md, docs/DEVELOPMENT.md, .ai/TASKS.md, .ai/HANDOFF.md |
| Validation | npm test (backend 453) PASS, npm run lint PASS (existing AuthContext.tsx warning), git diff --check PASS |
| Commit | `feat(entries): store one photo per list entry and keep it when re-adding from recently used` |
| Next Role | review |

---

### T-001 — review — 2026-12-17T15:09:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | next_task review round 2: the documentation fix is correct, behaviour is unchanged, tests and lint pass; nits 2–4 stay open by design. |
| Files Changed | .ai/REVIEW.md, .ai/TASKS.md, .ai/HANDOFF.md |
| Verdict | PASS_WITH_NOTES |
| Blocking Findings | none |
| Next Role | implement |

---

### T-001 — implement — 2026-12-17T15:10:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | commit_task: review PASS_WITH_NOTES with no open required fixes; marked T-001 done and created the task commit with the next_task handoff message. |
| Files Changed | .ai/TASKS.md, .ai/HANDOFF.md |
| Validation | Review round 2 PASS_WITH_NOTES; lint, build, typecheck, npm test (985 frontend + 453 backend), test:integration (74) and diff check passed during implementation and review. |
| Commit | `feat(entries): store one photo per list entry and keep it when re-adding from recently used` |
| Next Role | none |

---

### T-002 — implement — 2026-12-17T15:58:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | next_task: entry photos in the web app. Client-side compression (`utils/imageCompression.ts`), image API with offline cache, pruning and no queueing (`api/entryImages.ts`, `requestWith` core in `api/request.ts`), `useEntryImage`/`useIsOffline` hooks, tile thumbnail button, full-screen `ImageViewerSheet`, `EntryImagePicker` in the add/edit sheet (camera, gallery, paste), upload/remove in `useListEntries`, photo copy from recently used, EN/DE strings, E2E `entry-images.spec.js`. Deviations from the plan: a failed photo save is a typed `EntryImageSaveError` shown through a new `image` kind of `ListDetailError` (a client-only `errors.*` key is not allowed by `api/errors.test.ts`); the recently used section keeps its `onAdd` signature and the page looks the source entry up by text. |
| Files Changed | frontend/src/{types.ts, api/request.ts, api/entries.ts, api/history.ts, api/offlineStore.ts, api/entryImages.ts, utils/imageCompression.ts, hooks/useEntryImage.ts, hooks/useIsOffline.ts, components/EntryTile/*, components/EntryImagePicker/*, components/ImageViewerSheet/*, components/AddItemSheet/*, components/RecentlyUsedSection/*, pages/recentlyUsedState.ts, pages/ListDetailPage/*, locales/*/translation.json} plus tests; e2e/entry-images.spec.js, e2e/fixtures/cream.jpg; README.md, docs/DEVELOPMENT.md; .ai/TASKS.md, .ai/HANDOFF.md |
| Validation | Tests-first (new suites failed first); npm run lint PASS (existing AuthContext.tsx warning), npm run typecheck PASS, npm run build PASS, npm test PASS (1073 frontend + 453 backend), `npm run e2e -- e2e/entry-images.spec.js --trace off` PASS (×3), full normal E2E suite PASS (19 tests), git diff --check PASS. Playwright ran with the preinstalled Chromium through a scratch config (the pinned version's browser is not installed here). |
| Commit | `feat(entries): add a photo to an item from the camera, gallery or clipboard and view it full screen` |
| Next Role | review |

---

### T-002 — review — 2026-12-17T16:20:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | next_task review round 1: submit during compression and the 10 s deadline on photo transfers are major; quick add with a photo, viewer after a remote removal, remove after a failed load, generic photo error, stale cache writes and photos on queued entries are minor required fixes. |
| Files Changed | .ai/REVIEW.md, .ai/TASKS.md, .ai/HANDOFF.md |
| Verdict | FAIL |
| Blocking Findings | 1, 2 (major); 3, 4, 6, 7, 8, 9 (minor, required) |
| Next Role | implement |

---

### T-002 — implement — 2026-12-17T17:05:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | rework_task: addressed every required finding of review round 1. (1) the picker reports `onBusyChange`; the sheet cannot be submitted while a photo is compressed and locks the picker (`disabled`) while saving, with a re-entrancy guard. (2) photo PUT/DELETE/GET use `IMAGE_TRANSFER_TIMEOUT_MS` (60 s); downloads share one request per key and version and run at most `MAX_CONCURRENT_IMAGE_DOWNLOADS` (4) at once. (3) autocomplete quick add sends `{ kind: "keep" }` and leaves the picked photo in the sheet. (4) the viewer closes, and forgets its entry, when the entry or its photo disappears. (6) a stored photo that fails to load shows a placeholder with Remove. (7) `EntryImageSaveError` with an `ApiError` cause that has a code becomes a `request` error with that code. (8) a download never caches over a newer version. (9) photo changes on a `temp-` entry report `EntryImageSaveError` without a request. Optional: (11) `useIsOffline` uses `getReachability() === "offline"`, (12) the picker label id comes from `useId`. Not changed: (5) focus after check off, (10) defensive 304 branch. |
| Files Changed | frontend/src/{api/entryImages.ts, hooks/useIsOffline.ts, components/EntryImagePicker/*, components/AddItemSheet/AddItemSheet.tsx, pages/ListDetailPage/{ListDetailPage.tsx, listDetailErrors.ts, useListEntries.ts}} plus tests; docs/DEVELOPMENT.md; .ai/TASKS.md, .ai/HANDOFF.md |
| Validation | Tests-first: 16 new tests failed before the fixes; npm run lint PASS (existing AuthContext.tsx warning), typecheck PASS, build PASS, npm test PASS (1089 frontend + 453 backend), E2E entry-images.spec.js + lists.spec.js PASS (6), git diff --check PASS. |
| Commit | `feat(entries): add a photo to an item from the camera, gallery or clipboard and view it full screen` |
| Next Role | review |

---

### T-002 — review — 2026-12-17T17:20:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | next_task review round 2: all required findings of round 1 fixed with tests; optional 11 and 12 fixed too; notes 5 and 10 remain open by choice. |
| Files Changed | .ai/REVIEW.md, .ai/TASKS.md, .ai/HANDOFF.md |
| Verdict | PASS_WITH_NOTES |
| Blocking Findings | none |
| Next Role | implement (commit_task) |

---

### T-002 — implement — 2026-12-17T17:22:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | commit_task: review PASS_WITH_NOTES with no open required fixes; marked T-002 done and created the task commit with the next_task handoff message. |
| Files Changed | .ai/TASKS.md, .ai/HANDOFF.md |
| Validation | Review round 2 PASS_WITH_NOTES; lint, typecheck, build, npm test (1089 frontend + 453 backend), E2E entry-images + lists and diff check passed. |
| Commit | `feat(entries): add a photo to an item from the camera, gallery or clipboard and view it full screen` |
| Next Role | none |

---

### T-003 — implement — 2026-12-17T18:10:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | next_task: Android share target. Manifest `share_target` (POST multipart to `/share-target`, fields title/text/url/image). Pending-share store `shareTarget/pendingShareStore.js` (own IndexedDB DB, key `latest`, 24 h expiry, memory fallback without IndexedDB, factory for tests). Worker route `sw/shareTargetHandler.js` (first `image/*` file, trimmed text, always 303 to `/share`, absolute URL from the request). Protected lazy route `/share` with `SharePage` (preview after `compressImage`, New entry / Attach to entry, list chips, details from text/title/url, online-only save, upload failure switches to attach with the new entry, cancel clears). Logout clears the share; an expired session keeps it. nginx `location = /share-target` returns 303 `/share` with `absolute_redirect off` (relative Location behind the TLS proxy, beyond the plan). i18n keys use the `shareTarget.*` prefix because `share.*` belongs to list sharing. Docs in README, DEVELOPMENT.md and SETUP.md. |
| Files Changed | frontend/{vite.config.ts, src/vite-config.test.ts, src/shareTarget/*, src/sw/{shareTargetHandler.js, shareTargetHandler.test.js, service-worker.js, service-worker.test.js}, src/pages/SharePage/*, src/App.tsx, src/app.test.tsx, src/context/AuthContext.tsx, src/context/AuthContext.test.tsx, src/locales/*/translation.json}; docker/nginx.conf, backend/src/nginxCaching.test.js; e2e/share-target.spec.js, playwright.pwa.config.js; README.md, docs/DEVELOPMENT.md, docs/SETUP.md; .ai/TASKS.md, .ai/HANDOFF.md |
| Validation | Tests-first (new suites failed first); npm run lint PASS (existing AuthContext.tsx warning), typecheck PASS, build PASS, npm test PASS (1117 frontend + 454 backend), `npx playwright test --config playwright.pwa.config.js --trace off` PASS (10), git diff --check PASS. Manual check after deployment: share a photo from a messenger into the installed app on an Android phone. |
| Commit | `feat(pwa): share a photo from another Android app straight into a list` |
| Next Role | review |

---

### T-003 — review — 2026-12-17T18:30:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | next_task review round 1: stale entry selection after a list change and nginx's body limit in front of the `/share-target` fallback are minor required fixes; store rejection handling, mode fallback and duplicate radiogroup names are nits. |
| Files Changed | .ai/REVIEW.md, .ai/TASKS.md, .ai/HANDOFF.md |
| Verdict | FAIL |
| Blocking Findings | 1, 2 (minor, required) |
| Next Role | implement |

---

### T-003 — implement — 2026-12-17T18:55:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | rework_task: fixed findings 1 (stale entry selection after a list change), 3 (unobserved transaction rejection), 4 (mode fallback kept) and 5 (duplicate group names, hint linked with aria-describedby), each test-first. Finding 2 documented in SETUP.md/DEVELOPMENT.md instead of changing nginx, because the fix needs an existing nginx test narrowed (proposed in REVIEW.md for approval). |
| Files Changed | frontend/src/{pages/SharePage/*, shareTarget/*}; docs/SETUP.md, docs/DEVELOPMENT.md; .ai/TASKS.md, .ai/HANDOFF.md |
| Validation | lint PASS (existing warning), typecheck PASS, build PASS, npm test PASS (1121 frontend + 454 backend), PWA E2E PASS (10), git diff --check PASS. |
| Commit | `feat(pwa): share a photo from another Android app straight into a list` |
| Next Role | review |

---

### T-003 — review — 2026-12-17T19:05:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | next_task review round 2: findings 1, 3, 4, 5 fixed with tests; finding 2 documented, nginx follow-up proposed for human approval. |
| Files Changed | .ai/REVIEW.md, .ai/TASKS.md, .ai/HANDOFF.md |
| Verdict | PASS_WITH_NOTES |
| Blocking Findings | none |
| Next Role | implement (commit_task) |

---

### T-003 — implement — 2026-12-17T19:07:00Z

| Field | Value |
|-------|-------|
| Agent | claude |
| Summary | commit_task: review PASS_WITH_NOTES with no open required fixes; marked T-003 done and created the task commit with the next_task handoff message. |
| Files Changed | .ai/TASKS.md, .ai/HANDOFF.md |
| Validation | Review round 2 PASS_WITH_NOTES; lint, typecheck, build, npm test (1121 + 454), PWA E2E (10) and diff check passed. |
| Commit | `feat(pwa): share a photo from another Android app straight into a list` |
| Next Role | none |

---

### Cycle closed — v1.12.0 — 2026-12-17T16:17:03Z

| Field | Value |
|-------|-------|
| Summary | All tasks done; cycle closed |
| Version | v1.12.0 |

---

### Cycle closed — v1.13.0 — 2026-12-17T18:31:35Z

| Field | Value |
|-------|-------|
| Summary | UX audit fixes (list cards, accessibility, list options, confirmation sheets, offline banner, contrast, sheet buttons, login layout); cycle closed |
| Version | v1.13.0 |

---

### Cycle closed — v1.13.1 — 2026-12-17T19:55:38Z

| Field | Value |
|-------|-------|
| Summary | Add-item sheet reworked for phones: compact photo row without Paste, suggested icons and "All icons" in one row, full-height icon picker view; cycle closed |
| Version | v1.13.1 |

---
