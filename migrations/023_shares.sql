-- A share puts a post into a chat. Each row links the chat message that shows the post and the comment on the post
-- that links back to the message. The post is the comment's post. The message and the comment are ordinary rows in
-- their own tables, and nothing copies the post. The table starts empty, and no existing row changes.
CREATE TABLE shares (
    message_id TEXT PRIMARY KEY REFERENCES messages(id),
    comment_id TEXT NOT NULL UNIQUE REFERENCES comments(id)
);
