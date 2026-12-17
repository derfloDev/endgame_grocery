import { after, before, it } from "node:test";
import assert from "node:assert/strict";
import pino from "pino";
import request from "supertest";
import { createApp } from "../app.js";
import {
  TEST_JWT_SECRET,
  addMember,
  createEntry,
  createList,
  createTestDatabase,
  createUser,
  describeDb,
  signTestToken
} from "./helpers.js";

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const WEBP_BYTES = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x1a, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);

describeDb("entry images (PostgreSQL)", () => {
  let db;
  let app;

  before(async () => {
    db = await createTestDatabase();
    app = createApp({
      pool: db.pool,
      startWorkers: false,
      logger: pino({ level: "silent" }),
      config: { jwtSecret: TEST_JWT_SECRET, jwtExpiresIn: "1h" }
    });
  });

  after(async () => {
    await db?.close();
  });

  const as = (user) => ({ Authorization: `Bearer ${signTestToken(user.id, 0)}` });
  const imagePath = (listId, entryId) => `/api/lists/${listId}/entries/${entryId}/image`;
  const countImages = async (entryId) =>
    Number((await db.pool.query("SELECT COUNT(*) AS cnt FROM entry_images WHERE entry_id = $1", [entryId])).rows[0].cnt);

  async function setup() {
    const owner = await createUser(db.pool);
    const list = await createList(db.pool, { ownerId: owner.id });
    const entry = await createEntry(db.pool, { listId: list.id, text: "Face cream" });
    return { owner, list, entry };
  }

  function upload(user, listId, entryId, bytes = JPEG_BYTES, type = "image/jpeg") {
    return request(app).put(imagePath(listId, entryId)).set(as(user)).set("Content-Type", type).send(bytes);
  }

  it("uploads, serves, revalidates, replaces and removes an image", async () => {
    const { owner, list, entry } = await setup();

    const uploaded = await upload(owner, list.id, entry.id);
    assert.equal(uploaded.status, 200);
    assert.ok(uploaded.body.entry.image_updated_at, "the entry carries the image version");
    assert.equal(uploaded.body.entry.last_updated_by, owner.id);

    const listed = await request(app).get(`/api/lists/${list.id}/entries`).set(as(owner));
    assert.equal(listed.body.entries[0].image_updated_at, uploaded.body.entry.image_updated_at);
    assert.ok(!("data" in listed.body.entries[0]), "entry lists never carry the bytes");

    const served = await request(app)
      .get(imagePath(list.id, entry.id))
      .set(as(owner))
      .buffer(true)
      .parse((res, callback) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => callback(null, Buffer.concat(chunks)));
      });
    assert.equal(served.status, 200);
    assert.equal(served.headers["content-type"], "image/jpeg");
    assert.deepEqual(served.body, JPEG_BYTES);

    const revalidated = await request(app)
      .get(imagePath(list.id, entry.id))
      .set(as(owner))
      .set("If-None-Match", served.headers.etag);
    assert.equal(revalidated.status, 304);

    const replaced = await upload(owner, list.id, entry.id, WEBP_BYTES, "image/webp");
    assert.equal(replaced.status, 200);
    assert.notEqual(replaced.body.entry.image_updated_at, uploaded.body.entry.image_updated_at);
    assert.equal(await countImages(entry.id), 1);
    const stale = await request(app).get(imagePath(list.id, entry.id)).set(as(owner)).set("If-None-Match", served.headers.etag);
    assert.equal(stale.status, 200);
    assert.equal(stale.headers["content-type"], "image/webp");

    const removed = await request(app).delete(imagePath(list.id, entry.id)).set(as(owner));
    assert.equal(removed.status, 200);
    assert.equal(removed.body.entry.image_updated_at, null);
    assert.equal(await countImages(entry.id), 0);

    const again = await request(app).delete(imagePath(list.id, entry.id)).set(as(owner));
    assert.equal(again.status, 200);

    const gone = await request(app).get(imagePath(list.id, entry.id)).set(as(owner));
    assert.equal(gone.status, 404);
    assert.equal(gone.body.code, "entry_image.not_found");
  });

  it("lets members use images and keeps strangers out", async () => {
    const { owner, list, entry } = await setup();
    const member = await createUser(db.pool);
    const stranger = await createUser(db.pool);
    await addMember(db.pool, { listId: list.id, userId: member.id });

    assert.equal((await upload(member, list.id, entry.id)).status, 200);
    assert.equal((await request(app).get(imagePath(list.id, entry.id)).set(as(owner))).status, 200);
    assert.equal((await upload(stranger, list.id, entry.id)).status, 403);
    assert.equal((await request(app).get(imagePath(list.id, entry.id)).set(as(stranger))).status, 403);
    assert.equal((await request(app).delete(imagePath(list.id, entry.id)).set(as(stranger))).status, 403);
    assert.equal(await countImages(entry.id), 1);
  });

  it("does not attach an image to an entry of another list", async () => {
    const { owner, list } = await setup();
    const otherList = await createList(db.pool, { ownerId: owner.id, name: "Other" });
    const foreign = await createEntry(db.pool, { listId: otherList.id });

    const response = await upload(owner, list.id, foreign.id);

    assert.equal(response.status, 404);
    assert.equal(await countImages(foreign.id), 0);
  });

  it("removes the image together with its entry and its list", async () => {
    const { owner, list, entry } = await setup();
    await upload(owner, list.id, entry.id);

    assert.equal((await request(app).delete(`/api/lists/${list.id}/entries/${entry.id}`).set(as(owner))).status, 204);
    assert.equal(await countImages(entry.id), 0);

    const second = await createEntry(db.pool, { listId: list.id, text: "Shampoo" });
    await upload(owner, list.id, second.id);
    assert.equal((await request(app).delete(`/api/lists/${list.id}`).set(as(owner))).status, 204);
    assert.equal(await countImages(second.id), 0);
  });

  it("keeps the image on a done entry and copies it when the entry is added again", async () => {
    const { owner, list, entry } = await setup();
    await upload(owner, list.id, entry.id);
    await request(app).patch(`/api/lists/${list.id}/entries/${entry.id}`).set(as(owner)).send({ status: "done" });
    assert.equal(await countImages(entry.id), 1, "checking off keeps the image");

    const history = await request(app).get(`/api/lists/${list.id}/history`).set(as(owner));
    const item = history.body.history.find(({ text }) => text === "Face cream");
    assert.equal(item.image_entry_id, entry.id);
    assert.ok(item.image_updated_at);

    const readded = await request(app)
      .post(`/api/lists/${list.id}/entries`)
      .set(as(owner))
      .send({ text: "Face cream", image_from_entry_id: item.image_entry_id });

    assert.equal(readded.status, 201);
    assert.ok(readded.body.entry.image_updated_at);
    assert.equal(await countImages(readded.body.entry.id), 1);
    assert.equal(await countImages(entry.id), 1, "the done entry keeps its own copy");
  });

  it("never copies an image from another list", async () => {
    const { owner, list } = await setup();
    const otherList = await createList(db.pool, { ownerId: owner.id, name: "Other" });
    const foreign = await createEntry(db.pool, { listId: otherList.id });
    await upload(owner, otherList.id, foreign.id);

    const created = await request(app)
      .post(`/api/lists/${list.id}/entries`)
      .set(as(owner))
      .send({ text: "Face cream", image_from_entry_id: foreign.id });

    assert.equal(created.status, 201);
    assert.equal(created.body.entry.image_updated_at, null);
    assert.equal(await countImages(created.body.entry.id), 0);
  });

  it("drops the image of the oldest done entry when the done limit evicts it", async () => {
    const { owner, list } = await setup();
    const oldest = (
      await db.pool.query(
        "INSERT INTO entries (list_id, text, status, updated_at) VALUES ($1, 'Oldest', 'done', NOW() - interval '1 day') RETURNING id",
        [list.id]
      )
    ).rows[0];
    await upload(owner, list.id, oldest.id);
    // `upload` refreshes updated_at; put the entry back at the end of the eviction order.
    await db.pool.query("UPDATE entries SET updated_at = NOW() - interval '1 day' WHERE id = $1", [oldest.id]);
    await db.pool.query(
      `
        INSERT INTO entries (list_id, text, status)
        SELECT $1::uuid, 'done-' || n::text, 'done' FROM generate_series(1, 199) AS n
      `,
      [list.id]
    );
    const open = await createEntry(db.pool, { listId: list.id, text: "Fresh" });

    const response = await request(app).patch(`/api/lists/${list.id}/entries/${open.id}`).set(as(owner)).send({ status: "done" });

    assert.equal(response.status, 200);
    assert.equal((await db.pool.query("SELECT 1 FROM entries WHERE id = $1", [oldest.id])).rowCount, 0);
    assert.equal(await countImages(oldest.id), 0);
  });

  it("enforces the allowed types and the size limit in the database", async () => {
    const { list, entry } = await setup();
    void list;

    await assert.rejects(
      db.pool.query("INSERT INTO entry_images (entry_id, mime_type, data, byte_size) VALUES ($1, 'image/png', $2, 4)", [
        entry.id,
        Buffer.from("png!")
      ]),
      { code: "23514" }
    );
    await assert.rejects(
      db.pool.query("INSERT INTO entry_images (entry_id, mime_type, data, byte_size) VALUES ($1, 'image/jpeg', $2, 1048577)", [
        entry.id,
        Buffer.from("jpg!")
      ]),
      { code: "23514" }
    );
  });
});
