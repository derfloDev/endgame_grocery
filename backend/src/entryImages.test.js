import { describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "./app.js";
import { detectImageType, MAX_ENTRY_IMAGE_BYTES } from "./services/entryImageService.js";
import { withTransactions } from "./testHelpers.js";

const LIST_ID = "10000000-0000-4000-8000-000000000001";
const ENTRY_ID = "20000000-0000-4000-8000-000000000001";
const SOURCE_ENTRY_ID = "20000000-0000-4000-8000-000000000002";
const IMAGE_PATH = `/api/lists/${LIST_ID}/entries/${ENTRY_ID}/image`;
const IMAGE_UPDATED_AT = new Date("2026-12-17T10:00:00.000Z");

// Smallest byte sequences that carry the signatures the server checks.
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const WEBP_BYTES = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x1a, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);

const ACCESS_SQL = /SELECT l.id[\s\S]*FROM lists l/;

function createAuthedApp(pool, options = {}) {
  return createApp({
    pool: withTransactions(pool),
    sseManager: options.sseManager ?? createSseManagerSpy(),
    requireAuthMiddleware(req, _res, next) {
      req.user = { sub: "user-1" };
      next();
    }
  });
}

/**
 * Fake pool that answers the list access check, then hands every later query to `handlers` in
 * order. Every query is recorded so tests can assert what reached the database.
 */
function createPool({ access = true, handlers = [] } = {}) {
  const queries = [];
  let handlerIndex = 0;

  return {
    queries,
    async query(sql, params) {
      queries.push({ sql, params });

      if (ACCESS_SQL.test(sql)) {
        return { rows: access ? [{ id: LIST_ID }] : [] };
      }

      const handler = handlers[handlerIndex];
      handlerIndex += 1;

      if (!handler) {
        assert.fail(`unexpected query: ${sql}`);
      }

      return handler(sql, params);
    }
  };
}

function entryRow(overrides = {}) {
  return {
    id: ENTRY_ID,
    list_id: LIST_ID,
    text: "Face cream",
    status: "open",
    icon: null,
    details: "pink lid",
    created_at: "2026-12-17T09:00:00.000Z",
    updated_at: "2026-12-17T10:00:00.000Z",
    last_updated_by: "user-1",
    image_updated_at: IMAGE_UPDATED_AT.toISOString(),
    ...overrides
  };
}

describe("detectImageType", () => {
  it("recognises JPEG and WebP by their signatures", () => {
    assert.equal(detectImageType(JPEG_BYTES), "image/jpeg");
    assert.equal(detectImageType(WEBP_BYTES), "image/webp");
  });

  it("rejects other or truncated data", () => {
    assert.equal(detectImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), null);
    assert.equal(detectImageType(Buffer.from("RIFF")), null);
    assert.equal(detectImageType(Buffer.from([0xff, 0xd8])), null);
    assert.equal(detectImageType(Buffer.alloc(0)), null);
  });
});

describe("entry image upload", () => {
  it("stores the image, marks the entry and broadcasts entry:updated without a push job", async () => {
    const sseManager = createSseManagerSpy();
    const pool = createPool({
      handlers: [
        (sql, params) => {
          assert.match(sql, /UPDATE entries\s+SET\s+image_updated_at = NOW\(\)/);
          assert.match(sql, /updated_at = NOW\(\)/);
          assert.match(sql, /last_updated_by = \$3/);
          assert.match(sql, /WHERE id = \$1 AND list_id = \$2/);
          assert.match(sql, /RETURNING [^;]*image_updated_at/);
          assert.deepEqual(params, [ENTRY_ID, LIST_ID, "user-1"]);
          return { rows: [entryRow()] };
        },
        (sql, params) => {
          assert.match(sql, /INSERT INTO entry_images \(entry_id, mime_type, data, byte_size\)/);
          assert.match(sql, /ON CONFLICT \(entry_id\) DO UPDATE/);
          assert.equal(params[0], ENTRY_ID);
          assert.equal(params[1], "image/webp");
          assert.ok(Buffer.isBuffer(params[2]));
          assert.deepEqual(params[2], WEBP_BYTES);
          assert.equal(params[3], WEBP_BYTES.length);
          return { rows: [] };
        }
      ]
    });

    const response = await request(createAuthedApp(pool, { sseManager }))
      .put(IMAGE_PATH)
      .set("Content-Type", "image/webp")
      .send(WEBP_BYTES);

    assert.equal(response.status, 200);
    assert.equal(response.body.entry.id, ENTRY_ID);
    assert.equal(response.body.entry.image_updated_at, IMAGE_UPDATED_AT.toISOString());
    await flushMicrotasks();
    assert.deepEqual(sseManager.calls, [
      [LIST_ID, "entry:updated", { listId: LIST_ID, entryId: ENTRY_ID, actorId: "user-1", entry: entryRow() }]
    ]);
    assert.ok(!pool.queries.some(({ sql }) => /pending_push_jobs/.test(sql)), "image changes never notify");
  });

  it("denies non-members without writes or events", async () => {
    const sseManager = createSseManagerSpy();
    const pool = createPool({ access: false });

    const response = await request(createAuthedApp(pool, { sseManager }))
      .put(IMAGE_PATH)
      .set("Content-Type", "image/jpeg")
      .send(JPEG_BYTES);

    assert.equal(response.status, 403);
    assert.equal(response.body.code, "list.forbidden");
    assert.equal(pool.queries.length, 1);
    assert.deepEqual(sseManager.calls, []);
  });

  it("answers 404 for an entry of another list and stores nothing", async () => {
    const sseManager = createSseManagerSpy();
    const pool = createPool({ handlers: [() => ({ rows: [] })] });

    const response = await request(createAuthedApp(pool, { sseManager }))
      .put(IMAGE_PATH)
      .set("Content-Type", "image/jpeg")
      .send(JPEG_BYTES);

    assert.equal(response.status, 404);
    assert.equal(response.body.code, "entry.not_found");
    assert.ok(!pool.queries.some(({ sql }) => /INSERT INTO entry_images/.test(sql)));
    assert.deepEqual(sseManager.calls, []);
  });

  for (const [label, contentType, body] of [
    ["another content type", "image/png", Buffer.from([0x89, 0x50, 0x4e, 0x47])],
    ["a plain text body", "text/plain", "not an image"],
    ["bytes that do not match the declared type", "image/jpeg", WEBP_BYTES]
  ]) {
    it(`rejects ${label} with 415 before touching the database`, async () => {
      const pool = createPool();

      const response = await request(createAuthedApp(pool)).put(IMAGE_PATH).set("Content-Type", contentType).send(body);

      assert.equal(response.status, 415);
      assert.equal(response.body.code, "entry_image.unsupported_type");
      assert.equal(pool.queries.length, 0);
    });
  }

  it("rejects an empty body with 400", async () => {
    const pool = createPool();

    const response = await request(createAuthedApp(pool)).put(IMAGE_PATH).set("Content-Type", "image/jpeg").send(Buffer.alloc(0));

    assert.equal(response.status, 400);
    assert.equal(response.body.code, "validation.entry_image_required");
    assert.equal(pool.queries.length, 0);
  });

  it("rejects bodies over 1 MiB with a JSON 413", async () => {
    const pool = createPool();
    const oversized = Buffer.concat([JPEG_BYTES, Buffer.alloc(MAX_ENTRY_IMAGE_BYTES)]);

    const response = await request(createAuthedApp(pool)).put(IMAGE_PATH).set("Content-Type", "image/jpeg").send(oversized);

    assert.equal(response.status, 413);
    assert.equal(response.body.code, "request.too_large");
    assert.equal(pool.queries.length, 0);
  });

  it("accepts a body of exactly 1 MiB", async () => {
    const exact = Buffer.concat([JPEG_BYTES, Buffer.alloc(MAX_ENTRY_IMAGE_BYTES - JPEG_BYTES.length)]);
    const pool = createPool({
      handlers: [
        () => ({ rows: [entryRow()] }),
        (_sql, params) => {
          assert.equal(params[3], MAX_ENTRY_IMAGE_BYTES);
          return { rows: [] };
        }
      ]
    });

    const response = await request(createAuthedApp(pool)).put(IMAGE_PATH).set("Content-Type", "image/jpeg").send(exact);

    assert.equal(response.status, 200);
  });
});

describe("entry image download", () => {
  it("returns the bytes with type, ETag and private revalidation headers", async () => {
    const pool = createPool({
      handlers: [
        (sql, params) => {
          assert.match(sql, /FROM entries e\s+LEFT JOIN entry_images i ON i\.entry_id = e\.id/);
          assert.deepEqual(params, [ENTRY_ID, LIST_ID]);
          return { rows: [{ mime_type: "image/jpeg", data: JPEG_BYTES, image_updated_at: IMAGE_UPDATED_AT }] };
        }
      ]
    });

    const response = await request(createAuthedApp(pool)).get(IMAGE_PATH).buffer(true).parse(binaryParser);

    assert.equal(response.status, 200);
    assert.equal(response.headers["content-type"], "image/jpeg");
    assert.equal(response.headers.etag, `"${IMAGE_UPDATED_AT.getTime()}"`);
    assert.equal(response.headers["cache-control"], "private, no-cache");
    assert.equal(response.headers["x-content-type-options"], "nosniff");
    assert.deepEqual(response.body, JPEG_BYTES);
  });

  it("answers 304 when the client already has this version", async () => {
    const pool = createPool({
      handlers: [() => ({ rows: [{ mime_type: "image/jpeg", data: JPEG_BYTES, image_updated_at: IMAGE_UPDATED_AT }] })]
    });

    const response = await request(createAuthedApp(pool))
      .get(IMAGE_PATH)
      .set("If-None-Match", `"${IMAGE_UPDATED_AT.getTime()}"`);

    assert.equal(response.status, 304);
    assert.equal(response.headers.etag, `"${IMAGE_UPDATED_AT.getTime()}"`);
  });

  it("answers entry_image.not_found for an entry without an image", async () => {
    const pool = createPool({ handlers: [() => ({ rows: [{ mime_type: null, data: null, image_updated_at: null }] })] });

    const response = await request(createAuthedApp(pool)).get(IMAGE_PATH);

    assert.equal(response.status, 404);
    assert.equal(response.body.code, "entry_image.not_found");
  });

  it("answers entry.not_found for an unknown entry", async () => {
    const pool = createPool({ handlers: [() => ({ rows: [] })] });

    const response = await request(createAuthedApp(pool)).get(IMAGE_PATH);

    assert.equal(response.status, 404);
    assert.equal(response.body.code, "entry.not_found");
  });

  it("denies non-members", async () => {
    const pool = createPool({ access: false });

    const response = await request(createAuthedApp(pool)).get(IMAGE_PATH);

    assert.equal(response.status, 403);
    assert.equal(pool.queries.length, 1);
  });
});

describe("entry image removal", () => {
  it("removes the image, clears the marker and broadcasts entry:updated", async () => {
    const sseManager = createSseManagerSpy();
    const removed = entryRow({ image_updated_at: null });
    const pool = createPool({
      handlers: [
        (sql, params) => {
          assert.match(sql, /UPDATE entries\s+SET\s+image_updated_at = NULL/);
          assert.match(sql, /AND image_updated_at IS NOT NULL/);
          assert.deepEqual(params, [ENTRY_ID, LIST_ID, "user-1"]);
          return { rows: [removed] };
        },
        (sql, params) => {
          assert.match(sql, /DELETE FROM entry_images WHERE entry_id = \$1/);
          assert.deepEqual(params, [ENTRY_ID]);
          return { rows: [] };
        }
      ]
    });

    const response = await request(createAuthedApp(pool, { sseManager })).delete(IMAGE_PATH);

    assert.equal(response.status, 200);
    assert.equal(response.body.entry.image_updated_at, null);
    await flushMicrotasks();
    assert.deepEqual(sseManager.calls, [
      [LIST_ID, "entry:updated", { listId: LIST_ID, entryId: ENTRY_ID, actorId: "user-1", entry: removed }]
    ]);
  });

  it("is idempotent for an entry without an image and sends no event", async () => {
    const sseManager = createSseManagerSpy();
    const unchanged = entryRow({ image_updated_at: null });
    const pool = createPool({
      handlers: [
        () => ({ rows: [] }),
        (sql, params) => {
          assert.match(sql, /SELECT [^;]*image_updated_at[\s\S]*FROM entries\s+WHERE id = \$1 AND list_id = \$2/);
          assert.deepEqual(params, [ENTRY_ID, LIST_ID]);
          return { rows: [unchanged] };
        }
      ]
    });

    const response = await request(createAuthedApp(pool, { sseManager })).delete(IMAGE_PATH);

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.entry, unchanged);
    await flushMicrotasks();
    assert.deepEqual(sseManager.calls, []);
  });

  it("answers 404 for an unknown entry", async () => {
    const pool = createPool({ handlers: [() => ({ rows: [] }), () => ({ rows: [] })] });

    const response = await request(createAuthedApp(pool)).delete(IMAGE_PATH);

    assert.equal(response.status, 404);
    assert.equal(response.body.code, "entry.not_found");
  });

  it("denies non-members", async () => {
    const pool = createPool({ access: false });

    const response = await request(createAuthedApp(pool)).delete(IMAGE_PATH);

    assert.equal(response.status, 403);
    assert.equal(pool.queries.length, 1);
  });
});

describe("copying an image when an entry is created", () => {
  it("copies the image of a done entry of the same list into the new entry", async () => {
    const sseManager = createSseManagerSpy();
    const inserted = entryRow({ image_updated_at: null });
    const copied = entryRow();
    const pool = createPool({
      handlers: [
        (sql) => {
          assert.match(sql, /SELECT 1 FROM lists WHERE id = \$1 FOR UPDATE/);
          return { rows: [{}] };
        },
        () => ({ rows: [{ cnt: "0" }] }),
        (sql) => {
          assert.match(sql, /INSERT INTO entries/);
          return { rows: [inserted] };
        },
        (sql, params) => {
          assert.match(sql, /INSERT INTO entry_images \(entry_id, mime_type, data, byte_size\)/);
          assert.match(sql, /JOIN entries src ON src\.id = i\.entry_id/);
          assert.match(sql, /WHERE i\.entry_id = \$2 AND src\.list_id = \$3/);
          assert.match(sql, /UPDATE entries\s+SET image_updated_at = NOW\(\)/);
          assert.deepEqual(params, [ENTRY_ID, SOURCE_ENTRY_ID, LIST_ID]);
          return { rows: [copied] };
        },
        () => ({ rows: [] })
      ]
    });

    const response = await request(createAuthedApp(pool, { sseManager }))
      .post(`/api/lists/${LIST_ID}/entries`)
      .send({ text: "Face cream", image_from_entry_id: SOURCE_ENTRY_ID });

    assert.equal(response.status, 201);
    assert.equal(response.body.entry.image_updated_at, IMAGE_UPDATED_AT.toISOString());
    await flushMicrotasks();
    assert.equal(sseManager.calls[0][1], "entry:created");
    assert.equal(sseManager.calls[0][2].entry.image_updated_at, IMAGE_UPDATED_AT.toISOString());
  });

  it("keeps the new entry without an image when the source has none", async () => {
    const inserted = entryRow({ image_updated_at: null });
    const pool = createPool({
      handlers: [
        () => ({ rows: [{}] }),
        () => ({ rows: [{ cnt: "0" }] }),
        () => ({ rows: [inserted] }),
        () => ({ rows: [] }),
        () => ({ rows: [] })
      ]
    });

    const response = await request(createAuthedApp(pool))
      .post(`/api/lists/${LIST_ID}/entries`)
      .send({ text: "Face cream", image_from_entry_id: SOURCE_ENTRY_ID });

    assert.equal(response.status, 201);
    assert.equal(response.body.entry.image_updated_at, null);
  });

  it("rejects a malformed source id before touching the database", async () => {
    const pool = createPool();

    const response = await request(createAuthedApp(pool))
      .post(`/api/lists/${LIST_ID}/entries`)
      .send({ text: "Face cream", image_from_entry_id: "nope" });

    assert.equal(response.status, 400);
    assert.equal(response.body.code, "request.invalid_value");
    assert.equal(pool.queries.length, 0);
  });

  it("does not run the copy query without a source id", async () => {
    const pool = createPool({
      handlers: [
        () => ({ rows: [{}] }),
        () => ({ rows: [{ cnt: "0" }] }),
        () => ({ rows: [entryRow({ image_updated_at: null })] }),
        () => ({ rows: [] })
      ]
    });

    const response = await request(createAuthedApp(pool)).post(`/api/lists/${LIST_ID}/entries`).send({ text: "Face cream" });

    assert.equal(response.status, 201);
    assert.ok(!pool.queries.some(({ sql }) => /entry_images/.test(sql)));
  });
});

function binaryParser(res, callback) {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
}

async function flushMicrotasks() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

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
