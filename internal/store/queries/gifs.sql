-- name: ListGIFs :many
SELECT g.image_id, g.name, g.tags, i.width, i.height, i.uploader_id,
       EXISTS (SELECT 1 FROM gif_favourites f WHERE f.image_id = g.image_id AND f.user_id = sqlc.arg(viewer)) AS favourite
FROM community_gifs g JOIN images i ON i.id = g.image_id
ORDER BY g.created_at DESC, g.image_id DESC;

-- name: AddGIF :execrows
INSERT INTO community_gifs (image_id, name, tags, created_at) VALUES (?, ?, ?, ?)
ON CONFLICT(image_id) DO NOTHING;

-- name: RemoveGIF :exec
DELETE FROM community_gifs WHERE image_id = ?;

-- name: FavouriteGIF :execrows
INSERT INTO gif_favourites (image_id, user_id)
SELECT g.image_id, sqlc.arg(user_id) FROM community_gifs g WHERE g.image_id = sqlc.arg(image_id)
ON CONFLICT(image_id, user_id) DO UPDATE SET user_id = excluded.user_id;

-- name: UnfavouriteGIF :exec
DELETE FROM gif_favourites WHERE image_id = ? AND user_id = ?;

-- name: GetListedGIF :one
SELECT i.* FROM images i JOIN community_gifs g ON g.image_id = i.id WHERE g.image_id = ?;

-- name: DeleteUserGIFs :exec
DELETE FROM community_gifs WHERE image_id IN (SELECT id FROM images WHERE uploader_id = ?);

-- name: DeleteUserGIFFavourites :exec
DELETE FROM gif_favourites WHERE user_id = ?;
