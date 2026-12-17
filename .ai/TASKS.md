# TASKS

Use this board to coordinate handoff between planner, implementer, and reviewer.

Status values:
- `in_planning`
- `ready_for_implement`
- `in_implementation`
- `ready_for_review`
- `in_review`
- `ready_to_commit`
- `changes_requested`
- `done`

Command expectations:
- planner moves tasks into `in_planning` and `ready_for_implement`
- implementer moves tasks into `in_implementation`, `ready_for_review`, and `done`, and resumes work from `changes_requested` and `ready_to_commit`
- reviewer moves tasks into `in_review`, `ready_to_commit`, or `changes_requested`
- `status_cycle` should report deterministic task status, current owner role, and next recommended action based on this board

| Task ID | Scope | Status | Acceptance Criteria | Evidence | Next Role |
| --- | --- | --- | --- | --- | --- |
| T-001 | Backend: `entry_images` table + `entries.image_updated_at`, `PUT/GET/DELETE /api/lists/:id/entries/:entryId/image` (JPEG/WebP, ≤ 1 MiB, magic bytes, ETag), image field on every entry payload and SSE `entry:updated`, history `image_entry_id`, copy via `image_from_entry_id` on create, nginx `client_max_body_size 2m`; tests first; docs in DEVELOPMENT.md and SETUP.md (see .ai/PLAN.md Phase 1) | done | Migration up/down; endpoints with 403/404/413/415/304 as specified; cascade on entry/list delete and done eviction; history fields; copy only within the same list; SSE on upload/remove, no push; nginx test asserts body size; new error codes registered with DE/EN texts; lint/build/test pass, integration tests pass with a test DB | Tests-first: new/changed tests failed before implementation (migrations, entries columns, image routes, history, nginx); final lint PASS (existing AuthContext.tsx Fast Refresh warning), build PASS, typecheck PASS, npm test PASS (985 frontend + 453 backend), test:integration PASS (74, local PostgreSQL 16), git diff --check PASS; nginx -t not run locally (no Docker daemon), covered by the Dockerfile in CI; review round 1 FAIL (doc reason for nginx body limit), fixed in rework; round 2 PASS_WITH_NOTES (see .ai/REVIEW.md) | none |
| T-002 | Frontend: client-side compression (≤ 1280 px, WebP/JPEG, EXIF stripped), image API without offline queueing, IndexedDB image cache with pruning, tile thumbnail button + full-screen viewer, image section in add/edit sheet (camera, gallery, paste; disabled offline), recently used thumbnails and image copy, EN/DE strings; tests first; E2E `entry-images.spec.js`; docs in README.md and DEVELOPMENT.md (see .ai/PLAN.md Phase 2) | done | Entries without image unchanged; thumbnail tap opens viewer without toggling; add/edit/remove image works and updates other members live; seen images show offline, controls disabled offline; re-add from recently used shows the image; i18n key sets equal; lint/typecheck/build/test and the new E2E spec pass | Tests-first: new/changed suites failed before implementation (compression, image API, offline store keys, useEntryImage, tile, picker, viewer, sheet 4th argument, hooks, recently used, history mapping); lint PASS (existing AuthContext.tsx warning), typecheck PASS, build PASS, npm test PASS (1073 frontend + 453 backend), E2E entry-images.spec.js PASS (3 repeats), full normal E2E suite PASS (19), git diff --check PASS; mobile screenshots checked; review round 1 FAIL, rework fixed all required findings (16 new tests; npm test 1089 frontend + 453 backend; E2E entry-images + lists PASS); round 2 PASS_WITH_NOTES (see .ai/REVIEW.md) | none |
| T-003 | Android share target: manifest `share_target`, service-worker POST `/share-target` handler with IndexedDB pending-share store (24 h expiry, cleared on logout), protected `/share` page (list chips, new entry or attach to open entry, details prefilled from shared text, online-only save), nginx `/share-target` → 303 `/share` fallback; tests first; PWA E2E `share-target.spec.js`; docs in README.md, DEVELOPMENT.md and SETUP.md (see .ai/PLAN.md Phase 3) | done | Manifest asserted; handler saves image and redirects 303; `/share` survives login redirect; new-entry and attach flows create/upload and navigate to the list; cancel clears; offline keeps pending share; nginx fallback tested; lint/typecheck/build/test and PWA E2E pass; real-device Android check noted as manual | Tests-first: new suites failed before implementation (store, handler, SW route, manifest, SharePage, nginx, logout, login round-trip); lint PASS (existing AuthContext.tsx warning), typecheck PASS, build PASS (worker bundles the store), npm test PASS (1117 frontend + 454 backend), PWA E2E suite PASS (10, incl. share-target.spec.js), git diff --check PASS; real Android share sheet not testable here; review round 1 FAIL; rework: npm test 1121 frontend + 454 backend, PWA E2E PASS (10); round 2 PASS_WITH_NOTES (nginx 413 fallback documented, change proposed; see .ai/REVIEW.md) | none |
