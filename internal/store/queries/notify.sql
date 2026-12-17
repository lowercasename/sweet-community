-- Notifications sent to a user outside the app. These queries cover the user's own settings, the weekly
-- digest's counts, and the devices the user subscribed for push.

-- name: GetUserSetting :one
SELECT value FROM user_settings WHERE user_id = sqlc.arg(user_id) AND key = sqlc.arg(key);

-- name: SetUserSetting :exec
INSERT INTO user_settings (user_id, key, value) VALUES (sqlc.arg(user_id), sqlc.arg(key), sqlc.arg(value))
ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value;

-- name: ListDigestCandidates :many
-- Users who may be due a digest. A candidate is in the community, has a
-- verified address, has not turned the digest off, has not been seen for a
-- while, and has not been sent a digest for a while. The handler decides the
-- rest. since is the user's feed read position, or the time of the last
-- digest if that is later, so a week's counts are never repeated.
SELECT u.id, u.username, CAST(u.email AS TEXT) AS email,
       CAST(COALESCE(u.digest_sent_at, 0) AS INTEGER) AS sent_at,
       CAST(MAX(COALESCE((SELECT r.read_at FROM read_markers r WHERE r.user_id = u.id AND r.stream = 'feed:' || m.group_id), m.joined_at), COALESCE(u.digest_sent_at, 0)) AS INTEGER) AS since
FROM users u
JOIN memberships m ON m.user_id = u.id AND m.group_id = sqlc.arg(root)
LEFT JOIN user_settings st ON st.user_id = u.id AND st.key = 'digest'
WHERE u.removed_at IS NULL AND u.email_verified_at IS NOT NULL AND u.email IS NOT NULL
  AND COALESCE(st.value, 'weekly') != 'off'
  AND COALESCE((SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id), 0) < sqlc.arg(idle_before)
  AND COALESCE(u.digest_sent_at, 0) < sqlc.arg(sent_before)
ORDER BY u.username;

-- name: CountHomePostsSince :one
SELECT COUNT(*) FROM posts p JOIN groups g ON g.id = p.group_id AND g.deleted_at IS NULL
WHERE (p.group_id = sqlc.arg(root) OR (g.kind = 'group' AND g.visibility = 'open'))
  AND p.deleted_at IS NULL AND p.author_id != sqlc.arg(user_id) AND p.created_at > sqlc.arg(since);

-- name: CountRepliesSince :one
-- Counts other users' live comments on the user's posts since a time. A share's comment is not counted, because it
-- notifies nobody.
SELECT COUNT(*) FROM comments c JOIN posts p ON p.id = c.post_id
WHERE p.author_id = sqlc.arg(user_id) AND c.author_id != sqlc.arg(user_id) AND c.deleted_at IS NULL AND p.deleted_at IS NULL AND c.created_at > sqlc.arg(since)
  AND NOT EXISTS (SELECT 1 FROM shares s WHERE s.comment_id = c.id);

-- name: ListJoinedSince :many
-- Users who joined the community since a time, excluding the user.
SELECT u.username FROM memberships m JOIN users u ON u.id = m.user_id
WHERE m.group_id = sqlc.arg(root) AND m.joined_at > sqlc.arg(since) AND u.removed_at IS NULL AND u.id != sqlc.arg(user_id)
ORDER BY m.joined_at;

-- name: CountConversationsWithNewMessages :one
-- Counts the user's conversations that have live messages from other users
-- newer than both the user's read position (or join time) and the last digest.
SELECT COUNT(*) FROM memberships m
JOIN groups g ON g.id = m.group_id AND g.kind = 'dm' AND g.deleted_at IS NULL
LEFT JOIN read_markers r ON r.user_id = m.user_id AND r.stream = 'chat:' || m.group_id
WHERE m.user_id = sqlc.arg(user_id) AND m.hidden_at IS NULL
  AND EXISTS (SELECT 1 FROM messages x WHERE x.group_id = m.group_id AND x.deleted_at IS NULL AND x.author_id != m.user_id
              AND x.created_at > MAX(COALESCE(r.read_at, m.joined_at), sqlc.arg(since)));

-- name: SetDigestSentAt :exec
UPDATE users SET digest_sent_at = sqlc.arg(sent_at) WHERE id = sqlc.arg(id);

-- name: CreatePushSubscription :execrows
-- Only an explicit opt-in can move a browser to another account.
INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)
SELECT sqlc.arg(id), sqlc.arg(user_id), sqlc.arg(endpoint), sqlc.arg(p256dh), sqlc.arg(auth), sqlc.arg(created_at)
WHERE NOT EXISTS (
    SELECT 1 FROM push_subscriptions p WHERE p.endpoint = sqlc.arg(endpoint)
    AND (p.expired_at > 0 OR (CAST(sqlc.arg(recover_only) AS INTEGER) = 1 AND p.user_id != sqlc.arg(user_id)))
)
AND (CAST(sqlc.arg(recover_only) AS INTEGER) = 0 OR (
    SELECT count(*) FROM push_subscriptions p
    WHERE p.user_id = sqlc.arg(user_id) AND p.expired_at = 0 AND p.endpoint != sqlc.arg(endpoint)
) < CAST(sqlc.arg(device_limit) AS INTEGER))
ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at;

-- name: DeletePushSubscription :exec
-- Only the owner can remove a subscription.
DELETE FROM push_subscriptions WHERE expired_at = 0 AND endpoint = sqlc.arg(endpoint) AND user_id = sqlc.arg(user_id);

-- name: ExpirePushSubscription :exec
UPDATE push_subscriptions SET expired_at = ?, p256dh = '', auth = ''
WHERE id = ? AND user_id = ? AND p256dh = ? AND auth = ?;

-- name: ListPushSubscriptions :many
SELECT * FROM push_subscriptions WHERE expired_at = 0 AND user_id = sqlc.arg(user_id);

-- name: DeleteUserPushSubscriptions :exec
DELETE FROM push_subscriptions WHERE user_id = sqlc.arg(user_id);

-- name: TrimPushSubscriptions :exec
-- Keep expired subscriptions separately so adding a device cannot immediately restore a rejected endpoint.
DELETE FROM push_subscriptions WHERE push_subscriptions.user_id = sqlc.arg(user_id) AND push_subscriptions.id NOT IN (
    SELECT newest.id FROM push_subscriptions AS newest WHERE newest.user_id = sqlc.arg(user_id) AND (newest.expired_at = 0) = (push_subscriptions.expired_at = 0)
    ORDER BY newest.expired_at DESC, newest.created_at DESC, newest.id DESC LIMIT sqlc.arg(keep)
);

-- name: GetCurrentPushSubscription :one
SELECT * FROM push_subscriptions
WHERE expired_at = 0 AND id = ? AND user_id = ?;
