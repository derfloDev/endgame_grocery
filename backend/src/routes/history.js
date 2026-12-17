import { Router } from "express";
import { getPool } from "../db/client.js";
import { logger as defaultLogger } from "../logger.js";
import { requireAuth } from "../middleware/auth.js";
import { ensureListAccess } from "../middleware/listAccess.js";
import { sseManager as defaultSseManager } from "../sseManager.js";
import { ApiError } from "../errors.js";

/**
 * Creates the authenticated recently used history router backed by completed entries.
 *
 * @param {object} [options] Router dependencies.
 * @param {import("pg").Pool} [options.pool] Database pool.
 * @param {import("express").RequestHandler} [options.requireAuthMiddleware] Auth middleware.
 * @param {typeof defaultLogger} [options.logger] Application logger.
 * @param {typeof defaultSseManager} [options.sseManager] SSE broadcaster.
 * @returns {import("express").Router} Configured history router.
 */
export function createHistoryRouter({
  pool = getPool(),
  requireAuthMiddleware = requireAuth,
  logger = defaultLogger,
  sseManager = defaultSseManager
} = {}) {
  const router = Router({ mergeParams: true });

  router.use(requireAuthMiddleware);

  router.get("/", async (req, res, next) => {
    try {
      const hasAccess = await ensureListAccess(pool, req.params.id, req.user.sub);

      if (!hasAccess) {
        next(new ApiError(403, "list.forbidden", "You do not have access to this list."));
        return;
      }

      const result = await pool.query(
        `
          SELECT id, text, icon, details, image_updated_at
          FROM (
            SELECT DISTINCT ON (text) id, text, icon, details, image_updated_at, updated_at
            FROM entries
            WHERE list_id = $1
              AND status = 'done'
              AND NOT EXISTS (
                SELECT 1
                FROM entries e2
                WHERE e2.list_id = $1
                  AND e2.text = entries.text
                  AND e2.status = 'open'
              )
            ORDER BY text, updated_at DESC
          ) ranked
          ORDER BY updated_at DESC
          LIMIT 20
        `,
        [req.params.id]
      );

      res.json({
        // `image_entry_id` names the done entry whose image is copied when the item is added again.
        history: result.rows.map(({ id, text, icon, details, image_updated_at: imageUpdatedAt }) => ({
          text,
          icon,
          details,
          image_entry_id: imageUpdatedAt ? id : null,
          image_updated_at: imageUpdatedAt ?? null
        }))
      });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/", async (req, res, next) => {
    try {
      const hasAccess = await ensureListAccess(pool, req.params.id, req.user.sub);

      if (!hasAccess) {
        next(new ApiError(403, "list.forbidden", "You do not have access to this list."));
        return;
      }

      const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";

      if (!text) {
        next(new ApiError(400, "validation.history_text_required", "History item text is required."));
        return;
      }

      const result = await pool.query(
        `
          DELETE FROM entries
          WHERE list_id = $1
            AND text = $2
            AND status = 'done'
        `,
        [req.params.id, text]
      );

      if (result.rowCount > 0) {
        void sseManager
          .broadcastToList(pool, req.params.id, "history:updated", { listId: req.params.id })
          .catch((broadcastError) => {
            logger.error({ err: broadcastError }, "Failed to broadcast SSE event");
          });
      }

      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export default createHistoryRouter;
