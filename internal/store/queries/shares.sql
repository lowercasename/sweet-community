-- Shares link a post, the chat message that shows it and the comment that links back to the message (migration 023).

-- name: CreateShare :exec
INSERT INTO shares (message_id, comment_id, post_id) VALUES (sqlc.arg(message_id), sqlc.arg(comment_id), sqlc.arg(post_id));

-- name: ListLiveShareComments :many
-- The live comments of the shares whose messages are in a group, or whose message is one message. A message's
-- deletion deletes these comments. The comment may be on a post in another group.
SELECT c.id, c.post_id, p.group_id
FROM shares s JOIN messages m ON m.id = s.message_id JOIN comments c ON c.id = s.comment_id JOIN posts p ON p.id = c.post_id
WHERE (m.group_id = sqlc.narg(group_id) OR s.message_id = sqlc.narg(message_id)) AND c.deleted_at IS NULL;
