CREATE TABLE community_gifs (
    image_id TEXT PRIMARY KEY REFERENCES images(id),
    name TEXT NOT NULL,
    tags TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE gif_favourites (
    image_id TEXT NOT NULL REFERENCES community_gifs(image_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY(image_id, user_id)
);

DROP VIEW image_references;
CREATE VIEW image_references AS
    SELECT picture_id AS image_id FROM users WHERE picture_id IS NOT NULL
    UNION ALL
    SELECT picture_id FROM groups WHERE picture_id IS NOT NULL AND deleted_at IS NULL
    UNION ALL
    SELECT image_id FROM link_previews WHERE image_id IS NOT NULL
    UNION ALL
    SELECT image_id FROM live_image_uses UNION ALL SELECT image_id FROM community_gifs;
