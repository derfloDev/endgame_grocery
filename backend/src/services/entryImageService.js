import { withTransaction } from "../db/client.js";
import { ensureListAccess } from "../middleware/listAccess.js";
import { ENTRY_COLUMNS, broadcast } from "./entryService.js";

/** Largest accepted image (the browser shrinks images well below this before uploading). */
export const MAX_ENTRY_IMAGE_BYTES = 1024 * 1024;

/** Image types the API accepts; the browser re-encodes every picked image to one of them. */
export const ENTRY_IMAGE_TYPES = Object.freeze(["image/jpeg", "image/webp"]);

/**
 * Detects the image type from the file signature, so the stored type never depends on a header
 * alone.
 *
 * @param {Buffer} buffer Uploaded bytes.
 * @returns {"image/jpeg" | "image/webp" | null} Detected type, or null for anything else.
 */
export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    return null;
  }

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    buffer.length >= 12 &&
    buffer.toString("latin1", 0, 4) === "RIFF" &&
    buffer.toString("latin1", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

/**
 * Stores or replaces the image of an entry. The entry is marked (`image_updated_at`, `updated_at`,
 * `last_updated_by`) in the same transaction and `entry:updated` is broadcast. Image changes never
 * queue push notifications.
 *
 * @param {object} context Service context (`pool`, `sseManager`, `logger`, `userId`, `listId`).
 * @param {object} input Input.
 * @param {string} input.entryId Entry identifier.
 * @param {"image/jpeg" | "image/webp"} input.mimeType Validated image type.
 * @param {Buffer} input.data Validated image bytes.
 * @returns {Promise<{ status: "ok", entry: object } | { status: "forbidden" } | { status: "not_found" }>} Result.
 */
export async function putEntryImage(context, { entryId, mimeType, data }) {
  const { pool, userId, listId } = context;

  if (!(await ensureListAccess(pool, listId, userId))) {
    return { status: "forbidden" };
  }

  // Updating the entry first locks its row, so concurrent uploads for one entry run one at a time.
  const entry = await withTransaction(pool, async (client) => {
    const marked = await client.query(
      `
        UPDATE entries
        SET
          image_updated_at = NOW(),
          updated_at = NOW(),
          last_updated_by = $3
        WHERE id = $1 AND list_id = $2
        RETURNING ${ENTRY_COLUMNS}
      `,
      [entryId, listId, userId]
    );

    if (!marked.rows[0]) {
      return null;
    }

    await client.query(
      `
        INSERT INTO entry_images (entry_id, mime_type, data, byte_size)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (entry_id) DO UPDATE
        SET
          mime_type = EXCLUDED.mime_type,
          data = EXCLUDED.data,
          byte_size = EXCLUDED.byte_size,
          updated_at = NOW()
      `,
      [entryId, mimeType, data, data.length]
    );

    return marked.rows[0];
  });

  if (!entry) {
    return { status: "not_found" };
  }

  broadcast(context, listId, "entry:updated", { listId, entryId, actorId: userId, entry });

  return { status: "ok", entry };
}

/**
 * Reads the image of an entry.
 *
 * @param {object} context Service context (`pool`, `userId`, `listId`).
 * @param {object} input Input.
 * @param {string} input.entryId Entry identifier.
 * @returns {Promise<
 *   { status: "ok", mimeType: string, data: Buffer, imageUpdatedAt: Date }
 *   | { status: "forbidden" } | { status: "not_found" } | { status: "no_image" }
 * >} Result.
 */
export async function getEntryImage({ pool, userId, listId }, { entryId }) {
  if (!(await ensureListAccess(pool, listId, userId))) {
    return { status: "forbidden" };
  }

  const result = await pool.query(
    `
      SELECT i.mime_type, i.data, e.image_updated_at
      FROM entries e
      LEFT JOIN entry_images i ON i.entry_id = e.id
      WHERE e.id = $1 AND e.list_id = $2
    `,
    [entryId, listId]
  );

  const row = result.rows[0];

  if (!row) {
    return { status: "not_found" };
  }

  if (!row.data || !row.image_updated_at) {
    return { status: "no_image" };
  }

  return {
    status: "ok",
    mimeType: row.mime_type,
    data: row.data,
    imageUpdatedAt: new Date(row.image_updated_at)
  };
}

/**
 * Removes the image of an entry. Removing an image that does not exist succeeds without changing
 * the entry or sending an event.
 *
 * @param {object} context Service context (`pool`, `sseManager`, `logger`, `userId`, `listId`).
 * @param {object} input Input.
 * @param {string} input.entryId Entry identifier.
 * @returns {Promise<{ status: "ok", entry: object } | { status: "forbidden" } | { status: "not_found" }>} Result.
 */
export async function deleteEntryImage(context, { entryId }) {
  const { pool, userId, listId } = context;

  if (!(await ensureListAccess(pool, listId, userId))) {
    return { status: "forbidden" };
  }

  const outcome = await withTransaction(pool, async (client) => {
    const cleared = await client.query(
      `
        UPDATE entries
        SET
          image_updated_at = NULL,
          updated_at = NOW(),
          last_updated_by = $3
        WHERE id = $1 AND list_id = $2 AND image_updated_at IS NOT NULL
        RETURNING ${ENTRY_COLUMNS}
      `,
      [entryId, listId, userId]
    );

    if (cleared.rows[0]) {
      await client.query("DELETE FROM entry_images WHERE entry_id = $1", [entryId]);
      return { entry: cleared.rows[0], changed: true };
    }

    const current = await client.query(
      `
        SELECT ${ENTRY_COLUMNS}
        FROM entries
        WHERE id = $1 AND list_id = $2
      `,
      [entryId, listId]
    );

    return current.rows[0] ? { entry: current.rows[0], changed: false } : null;
  });

  if (!outcome) {
    return { status: "not_found" };
  }

  if (outcome.changed) {
    broadcast(context, listId, "entry:updated", { listId, entryId, actorId: userId, entry: outcome.entry });
  }

  return { status: "ok", entry: outcome.entry };
}
