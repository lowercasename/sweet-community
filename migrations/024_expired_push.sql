-- A browser can return a subscription after its push service has rejected it.
ALTER TABLE push_subscriptions ADD COLUMN expired_at INTEGER NOT NULL DEFAULT 0;
