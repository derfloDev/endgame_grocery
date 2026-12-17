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

