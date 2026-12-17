import { describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "./app.js";

function createAuthedApp(pool, options = {}) {
  return createApp({
    pool,
    sseManager: options.sseManager ?? createSseManagerSpy(),
    requireAuthMiddleware(req, _res, next) {
      req.user = { sub: "user-1" };
      next();
    }
  });
}

describe("history routes", () => {
  it("requires authentication", async () => {
    const pool = {
      async query() {
        assert.fail("pool.query should not be called when auth is missing");
      }
    };

    const response = await request(createApp({ pool })).get("/api/lists/10000000-0000-4000-8000-000000000001/history");

    assert.equal(response.status, 401);
  });

  it("returns 403 when the caller cannot access the list", async () => {
    const pool = {
      async query(sql, params) {
        assert.match(sql, /SELECT l.id/);
        assert.deepEqual(params, ["10000000-0000-4000-8000-000000000001", "user-1"]);

        return { rows: [] };
      }
    };

    const response = await request(createAuthedApp(pool)).get("/api/lists/10000000-0000-4000-8000-000000000001/history");

    assert.equal(response.status, 403);
    assert.equal(response.body.error, "You do not have access to this list.");
  });

  it("returns filtered recently used items in ranked order", async () => {
    let callCount = 0;
    const pool = {
      async query(sql, params) {
        callCount += 1;

        if (callCount === 1) {
          assert.match(sql, /SELECT l.id/);
          assert.deepEqual(params, ["10000000-0000-4000-8000-000000000001", "user-1"]);

          return { rows: [{ id: "10000000-0000-4000-8000-000000000001" }] };
        }

        assert.match(sql, /FROM entries/);
        assert.match(sql, /status = 'done'/);
        assert.match(sql, /NOT EXISTS/);
        assert.match(sql, /e2\.status\s*=\s*'open'/);
        assert.match(sql, /ORDER BY updated_at DESC/);
        assert.match(sql, /LIMIT 20/);
        assert.deepEqual(params, ["10000000-0000-4000-8000-000000000001"]);

        return {
          rows: [
            { text: "Tomatoes", icon: "IconSalad", details: "Cherry tomatoes" },
            { text: "Bread", icon: null, details: null }
          ]
        };
      }
    };

    const response = await request(createAuthedApp(pool)).get("/api/lists/10000000-0000-4000-8000-000000000001/history");

    assert.equal(response.status, 200);
    assert.equal(callCount, 2);
    assert.deepEqual(response.body, {
      history: [
        { text: "Tomatoes", icon: "IconSalad", details: "Cherry tomatoes", image_entry_id: null, image_updated_at: null },
        { text: "Bread", icon: null, details: null, image_entry_id: null, image_updated_at: null }
      ]
    });
  });

  it("names the done entry that holds an image so clients can copy it", async () => {
    let callCount = 0;
    const pool = {
      async query(sql) {
        callCount += 1;

        if (callCount === 1) {
          return { rows: [{ id: "10000000-0000-4000-8000-000000000001" }] };
        }

        assert.match(sql, /SELECT DISTINCT ON \(text\) id, text, icon, details, image_updated_at, updated_at/);

        return {
          rows: [
            {
              id: "20000000-0000-4000-8000-000000000001",
              text: "Face cream",
              icon: null,
              details: "pink lid",
              image_updated_at: "2026-12-17T10:00:00.000Z"
            },
            { id: "20000000-0000-4000-8000-000000000002", text: "Bread", icon: null, details: null, image_updated_at: null }
          ]
        };
      }
    };

    const response = await request(createAuthedApp(pool)).get("/api/lists/10000000-0000-4000-8000-000000000001/history");

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.history, [
      {
        text: "Face cream",
        icon: null,
        details: "pink lid",
        image_entry_id: "20000000-0000-4000-8000-000000000001",
        image_updated_at: "2026-12-17T10:00:00.000Z"
      },
      { text: "Bread", icon: null, details: null, image_entry_id: null, image_updated_at: null }
    ]);
  });

  it("returns an empty history array when nothing matches", async () => {
    let callCount = 0;
    const pool = {
      async query() {
        callCount += 1;

        if (callCount === 1) {
          return { rows: [{ id: "10000000-0000-4000-8000-000000000001" }] };
        }

        return { rows: [] };
      }
    };

    const response = await request(createAuthedApp(pool)).get("/api/lists/10000000-0000-4000-8000-000000000001/history");

    assert.equal(response.status, 200);
    assert.equal(callCount, 2);
    assert.deepEqual(response.body, { history: [] });
  });

  it("deletes all done entries with the requested text", async () => {
    const sseManager = createSseManagerSpy();
    let callCount = 0;
    const pool = {
      async query(sql, params) {
        callCount += 1;

        if (callCount === 1) {
          assert.match(sql, /SELECT l.id/);
          assert.deepEqual(params, ["10000000-0000-4000-8000-000000000001", "user-1"]);

          return { rows: [{ id: "10000000-0000-4000-8000-000000000001" }] };
        }

        assert.match(sql, /DELETE FROM entries/);
        assert.match(sql, /status = 'done'/);
        assert.deepEqual(params, ["10000000-0000-4000-8000-000000000001", "Milk"]);

        return { rowCount: 2, rows: [] };
      }
    };

    const response = await request(createAuthedApp(pool, { sseManager }))
      .delete("/api/lists/10000000-0000-4000-8000-000000000001/history")
      .send({ text: "Milk" });

    assert.equal(response.status, 204);
    assert.equal(callCount, 2);
    assert.deepEqual(sseManager.calls, [
      ["10000000-0000-4000-8000-000000000001", "history:updated", { listId: "10000000-0000-4000-8000-000000000001" }]
    ]);
  });

  it("returns 204 when the requested history item does not exist", async () => {
    const sseManager = createSseManagerSpy();
    let callCount = 0;
    const pool = {
      async query() {
        callCount += 1;

        if (callCount === 1) {
          return { rows: [{ id: "10000000-0000-4000-8000-000000000001" }] };
        }

        return { rowCount: 0, rows: [] };
      }
    };

    const response = await request(createAuthedApp(pool, { sseManager }))
      .delete("/api/lists/10000000-0000-4000-8000-000000000001/history")
      .send({ text: "Missing item" });

    assert.equal(response.status, 204);
    assert.equal(callCount, 2);
    assert.deepEqual(sseManager.calls, []);
  });

  it("does not delete open entries with the same text", async () => {
    let deleteSql = "";
    const pool = {
      async query(sql) {
        if (!deleteSql) {
          deleteSql = sql;
          return { rows: [{ id: "10000000-0000-4000-8000-000000000001" }] };
        }

        deleteSql = sql;
        return { rowCount: 1, rows: [] };
      }
    };

    const response = await request(createAuthedApp(pool))
      .delete("/api/lists/10000000-0000-4000-8000-000000000001/history")
      .send({ text: "Bread" });

    assert.equal(response.status, 204);
    assert.match(deleteSql, /status = 'done'/);
    assert.doesNotMatch(deleteSql, /status <> 'open'/);
  });
});

function createSseManagerSpy() {
  return {
    calls: [],
    broadcastToList(pool, listId, eventType, data) {
      void pool;
      this.calls.push([listId, eventType, data]);
      return Promise.resolve();
    }
  };
}
