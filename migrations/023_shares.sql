-- A share puts a post into a chat. Each row links the post, the chat message that shows it, and the comment on the
-- post that links back to the message. The message and the comment are ordinary rows in their own tables, with no
-- copy of the post. Deleting the message deletes the comment. The comment can be deleted on its own, and the row stays,
-- so the message still shows the post. The table starts empty. No existing post, message or comment changes.
CREATE TABLE shares (
    message_id TEXT PRIMARY KEY REFERENCES messages(id),
    comment_id TEXT NOT NULL UNIQUE REFERENCES comments(id),
    post_id    TEXT NOT NULL REFERENCES posts(id)
);
