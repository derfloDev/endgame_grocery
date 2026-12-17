const shorthands = undefined;

/**
 * One optional image per entry. The bytes live in their own table so entry queries never load
 * them; `entries.image_updated_at` is the marker (and version) that every entry payload carries.
 * The size limit matches the upload limit of the API (1 MiB).
 */
function up(pgm) {
  pgm.addColumns("entries", {
    image_updated_at: {
      type: "timestamptz",
      notNull: false
    }
  });

  pgm.createTable("entry_images", {
    entry_id: {
      type: "uuid",
      primaryKey: true,
      references: "entries(id)",
      onDelete: "CASCADE"
    },
    mime_type: { type: "text", notNull: true },
    data: { type: "bytea", notNull: true },
    byte_size: { type: "integer", notNull: true },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("CURRENT_TIMESTAMP") },
    updated_at: { type: "timestamptz", notNull: true, default: pgm.func("CURRENT_TIMESTAMP") }
  });
  pgm.addConstraint("entry_images", "entry_images_mime_type_check", {
    check: "mime_type IN ('image/jpeg', 'image/webp')"
  });
  pgm.addConstraint("entry_images", "entry_images_byte_size_check", {
    check: "byte_size > 0 AND byte_size <= 1048576"
  });
}

function down(pgm) {
  pgm.dropTable("entry_images");
  pgm.dropColumns("entries", ["image_updated_at"]);
}

module.exports = {
  shorthands,
  up,
  down
};
