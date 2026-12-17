# ROADMAP

Goal: one optional photo per list entry. Members can take it with the camera, pick it from the
gallery or paste it from the clipboard, see it as a thumbnail on the tile and open it full
screen. On Android, a photo shared from another app (for example a messenger) becomes a new
entry or is attached to an existing one.

Motivation: a partner sends a photo of the exact product ("the cream with the pink lid"). Today
that photo cannot be stored with the entry, so in the shop you scroll through chats.

Status: roadmap refinement done (2026-12-17). All decisions are resolved (see "Decisions").
Mockup: Claude design canvas "Bild pro Eintrag – Mockup". The screens show the flow; the visual
design of the current app (tile grid, flat sections, recently used as tiles) wins where the
mockup differs.

## Priority 1 — store and serve one image per entry (backend)

- New table `entry_images` (one row per entry, `ON DELETE CASCADE`) holding the bytes, plus a
  nullable `entries.image_updated_at` that every entry payload (REST, SSE) carries.
- Endpoints under `/api/lists/:id/entries/:entryId/image`: `PUT` (raw body, JPEG or WebP,
  at most 1 MiB), `GET` (bytes with `ETag`, private cache), `DELETE`.
- Image changes update the entry (`updated_at`, `last_updated_by`) and send `entry:updated`.
- Recently used keeps the image: the history response names the done entry that holds it, and
  creating an entry may copy the image from that done entry of the same list.
- nginx accepts request bodies up to 2 MiB under `/api/`.

## Priority 2 — attach, show and view images (frontend)

- The browser shrinks every picked image to at most 1280 px on the long edge and re-encodes it
  (WebP, JPEG fallback). This also strips EXIF data, including the GPS location.
- Add/edit sheet: an "Image (optional)" section with Camera, Gallery and Paste, a preview and a
  remove button.
- Tile: a thumbnail replaces the icon and is its own button that opens a full-screen viewer.
  Tap on the tile still toggles, long press still edits.
- Viewer: image, name, details, close, "Check off" / "Reopen" and "Edit".
- Recently used tiles show the thumbnail, and re-adding copies the image.
- Offline: images already seen are cached in IndexedDB and shown offline. Upload and removal
  need a connection; the controls are disabled offline with a hint.

## Priority 3 — Android share target (PWA)

- The web app manifest declares a `share_target` for images.
- The service worker accepts the shared `POST /share-target`, keeps the image and text in
  IndexedDB and opens `/share`.
- `/share` (signed in): pick a list, save as a new entry or attach to an existing open entry,
  entry text, details prefilled from the shared text.
- nginx answers a `POST /share-target` that reaches it (no service worker) with a redirect to
  `/share`, which then explains that nothing was received.

## Documentation

- `README.md` features, `docs/DEVELOPMENT.md` (entries API, live updates, offline, service
  worker, localization, tests), `docs/SETUP.md` (nginx body size, share target fallback,
  database growth, Cloudflare note).

## Out of scope

- Several images per entry, image editing or cropping.
- Image upload while offline (no queueing of binary bodies).
- Server-side image processing (no `sharp` in the backend) and separate thumbnail variants.
- Images in the API-key v1 API (`/api/v1`) and in push notifications.
- Web Share Target on iOS/Safari (not supported by WebKit).

## Decisions (user, 2026-12-17)

- D1 Storage: PostgreSQL, table `entry_images` (`bytea`), no file volume.
- D2 Done entries keep their image. Re-adding from recently used copies it.
- D3 Offline: viewing from the local cache works offline; upload and removal are online only.
- D4 Share target, first version: new entry and attach to an existing open entry.
- D5 (planner default) One image per entry, stored at most 1 MiB after client-side
  compression. Accepted types: `image/jpeg`, `image/webp`.

## Acceptance criteria (summary; details in `.ai/PLAN.md`)

- A member adds a photo while adding or editing an entry. Every member sees the thumbnail live
  and can open the full image. Removing it works the same way.
- Non-members get 403. Wrong types get 415, bodies over 1 MiB get 413, all with JSON error codes.
- Deleting an entry or a list removes its image.
- After checking off and re-adding from recently used, the new entry shows the same image.
- With the network off, images seen before still show. The image controls are disabled with a
  hint.
- On Android with the installed PWA, sharing a photo to "Endgame Grocery" opens `/share`, and
  saving creates or updates the entry with the image.
- `npm run lint`, `npm run build`, `npm test` and the relevant Playwright specs pass.
