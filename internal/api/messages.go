package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"slices"

	"github.com/google/uuid"

	"sweet/internal/db"
	"sweet/internal/events"
	"sweet/internal/perm"
	"sweet/internal/sanitize"
	"sweet/internal/store"
)

// Message is one chat message in a group's room.
type Message struct {
	ID        string `json:"id"`
	GroupID   string `json:"group_id"`
	Author    User   `json:"author"`
	BodyHTML  string `json:"body_html"`
	BodyText  string `json:"body_text"`
	CreatedAt int64  `json:"created_at"`
	EditedAt  *int64 `json:"edited_at"`
	// ReplyTo is the message this one replies to, or nil.
	ReplyTo *ReplyTo `json:"reply_to"`
	// Kind is "message", or "joined" or "added" for a line in the chat. A line has no body. Its author joined, or
	// added Subject.
	Kind      string     `json:"kind"`
	Subject   *User      `json:"subject"`
	Reactions []Reaction `json:"reactions"`
	// Share is set on a message that shares a post. The message has no body. The client shows the post's current
	// state, which it fetches with the post's own permission check.
	Share *MessageShare `json:"share"`
	Can   Can           `json:"can"`
}

// MessageShare names the post that a message shares.
type MessageShare struct {
	PostID string `json:"post_id"`
}

// ReplyTo is a snippet of the message a reply answers, built from the
// saved quote and original author. Once the original is deleted, only its
// id and Deleted are sent, so the deleted text is not shown.
type ReplyTo struct {
	ID      string `json:"id"`
	Author  *User  `json:"author"`
	Text    string `json:"text"`
	Deleted bool   `json:"deleted"`
	// Shared is true when the original shares a post, so its text is empty.
	Shared bool `json:"shared"`
}

// listMessages returns one page of a group's chat, newest first. The client sorts it for display.
//
//   - With no cursor, the page holds the newest messages.
//   - ?before= is a page of the messages before the cursor's position.
//   - ?from= is a page of the messages at or after the cursor's position. Its next_before is the cursor itself, so the
//     page before it starts at the same position, even when this page is empty.
//   - ?around= is a page around one message, half before it and half from it. A link to an old message needs one
//     request at any depth.
//
// next_before and next_after are the cursors for the next older and newer pages, or null when there are none. A page
// from ?before= has no next_after. The client fetches it only to extend the loaded pages backwards.
func (s *Server) listMessages(w http.ResponseWriter, r *http.Request) {
	g, a := groupFrom(r.Context())
	before, limit, err := pageParams(r, 50, 200)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	// A page from ?from= starts with its cursor's message, so it needs room for at least one more to move forward.
	limit = max(limit, 2)
	q := r.URL.Query()
	from, around := q.Get("from"), q.Get("around")
	cursors := 0
	for _, v := range []string{q.Get("before"), from, around} {
		if v != "" {
			cursors++
		}
	}
	if cursors > 1 {
		writeErr(w, http.StatusBadRequest, "Use only one of before, from and around")
		return
	}
	var older, newer []Message
	var nextBefore, nextAfter *string
	switch {
	case around != "":
		target, lookupErr := s.q().GetMessage(r.Context(), around)
		if errors.Is(lookupErr, sql.ErrNoRows) || (lookupErr == nil && target.GroupID != g.ID) {
			writeErr(w, http.StatusNotFound, "This message was deleted or is not in this chat")
			return
		}
		if lookupErr != nil {
			writeErr(w, http.StatusInternalServerError, lookupErr.Error())
			return
		}
		at := pageCursor{target.CreatedAt, target.ID}
		if older, nextBefore, err = s.messagesBefore(r.Context(), a, g.ID, at, limit/2); err == nil {
			newer, nextAfter, err = s.messagesFrom(r.Context(), a, g.ID, at, limit-limit/2)
		}
	case from != "":
		at, cursorErr := decodeCursor(from)
		if cursorErr != nil {
			writeErr(w, http.StatusBadRequest, cursorErr.Error())
			return
		}
		nextBefore = &from
		newer, nextAfter, err = s.messagesFrom(r.Context(), a, g.ID, at, limit)
	default:
		older, nextBefore, err = s.messagesBefore(r.Context(), a, g.ID, before, limit)
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	slices.Reverse(newer)
	msgs := append(append(make([]Message, 0, len(newer)+len(older)), newer...), older...)
	writeJSON(w, http.StatusOK, map[string]any{"messages": msgs, "next_before": nextBefore, "next_after": nextAfter})
}

// messagesBefore returns up to limit messages before a position, newest first, and the cursor for the next older page.
func (s *Server) messagesBefore(ctx context.Context, a perm.Actor, groupID string, at pageCursor, limit int) ([]Message, *string, error) {
	rows, err := s.q().ListMessages(ctx, store.ListMessagesParams{GroupID: groupID, Before: at.CreatedAt, BeforeID: at.ID, PageSize: int64(limit + 1)})
	if err != nil {
		return nil, nil, err
	}
	msgs, next := messagePage(a, rows, limit)
	return msgs, next, nil
}

// messagesFrom returns up to limit messages at or after a position, oldest first, and the cursor for the next newer
// page.
func (s *Server) messagesFrom(ctx context.Context, a perm.Actor, groupID string, at pageCursor, limit int) ([]Message, *string, error) {
	rows, err := s.q().ListMessagesFrom(ctx, store.ListMessagesFromParams{GroupID: groupID, FromAt: at.CreatedAt, FromID: at.ID, PageSize: int64(limit + 1)})
	if err != nil {
		return nil, nil, err
	}
	msgs, next := messagePage(a, rows, limit)
	return msgs, next, nil
}

// messagePage builds the viewer's page of up to limit messages from up to limit+1 rows of a message list query, and
// the cursor for the next page in the same direction.
func messagePage[R store.ListMessagesRow | store.ListMessagesFromRow](a perm.Actor, rows []R, limit int) ([]Message, *string) {
	msgs := make([]Message, 0, len(rows))
	for _, row := range rows {
		msgs = append(msgs, viewedMessage(a, store.GetMessageRow(row)))
	}
	return page(msgs, limit, messagePosition)
}

func viewedMessage(a perm.Actor, row store.GetMessageRow) Message {
	m := wireMessage(row)
	return *forViewer(a, &m, Settings{}).(*Message)
}

func messagePosition(m Message) pageCursor { return pageCursor{m.CreatedAt, m.ID} }

func (s *Server) createMessage(w http.ResponseWriter, r *http.Request) {
	clean, replyTo, ok := readMessageBody(w, r)
	if !ok {
		return
	}
	id, err := uuid.NewV7()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	author, _ := userFrom(r.Context())
	now := db.Now()
	// One transaction writes the message, a notification to each user it
	// mentions, a reply notification to the author of the message it replies
	// to, and in a conversation a notification to the other member.
	s.loggedMany(w, r, now, func(qtx *store.Queries) ([]events.Entry, any, int, error) {
		g, a, status, err := s.groupActor(r, qtx)
		if err != nil {
			return nil, nil, status, err
		}
		if !perm.Write(a) {
			return nil, nil, http.StatusForbidden, errors.New("Not allowed")
		}
		if g.Mode == perm.ModePosts {
			return nil, nil, http.StatusForbidden, errors.New("This room has no chat")
		}

		// A reply must point at a live message in this chat.
		answered := "" // the author of the message replied to
		reply := sql.NullString{}
		if replyTo != nil {
			owners, err := qtx.GetMessageOwners(r.Context(), *replyTo)
			if errors.Is(err, sql.ErrNoRows) || (err == nil && (owners.GroupID != g.ID || owners.Kind != MessageKind)) {
				return nil, nil, http.StatusBadRequest, errors.New("You can only reply to a message in this chat")
			}
			if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			answered = owners.AuthorID
			reply = sql.NullString{String: *replyTo, Valid: true}
		}
		if err := qtx.CreateMessage(r.Context(), store.CreateMessageParams{ID: id.String(), GroupID: g.ID, AuthorID: author.ID, BodyHtml: clean, BodyText: sanitize.Text(clean), CreatedAt: now, ReplyTo: reply}); err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		if status, err := recordUses(r.Context(), qtx, "message", id.String(), author.ID, clean); err != nil {
			return nil, nil, status, err
		}
		m, entries, err := sentMessage(r, qtx, g, id.String(), author.ID, answered, clean, now)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		return entries, m, http.StatusCreated, nil
	})
}

// sentMessage re-reads a message that a handler has just written, and notifies the chat of it. It returns the
// message, and its events: the message, then the notifications. answered is the author of the message it replies to,
// or empty. createMessage and sharePost send their messages with it.
func sentMessage(r *http.Request, qtx *store.Queries, g Group, id, author, answered, body string, now int64) (*Message, []events.Entry, error) {
	row, err := qtx.GetMessage(r.Context(), id)
	if err != nil {
		return nil, nil, err
	}
	m := wireMessage(row)
	told, err := notifyMessage(r, qtx, g, author, answered, m.ID, body, now)
	if err != nil {
		return nil, nil, err
	}
	return &m, append([]events.Entry{{Kind: "message", Payload: &m}}, told...), nil
}

// deleteMessage deletes a message. perm.DeleteMessage decides who may. removeMessage does the deletion.
// messageActor resolves a message's owners and the viewer's Actor in the message's group. A message the viewer cannot
// see returns 404.
func (s *Server) messageActor(r *http.Request, q *store.Queries, id string) (store.GetMessageOwnersRow, perm.Actor, int, error) {
	owners, err := q.GetMessageOwners(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		return owners, perm.Actor{}, http.StatusNotFound, errors.New("No such message")
	}
	if err != nil {
		return owners, perm.Actor{}, http.StatusInternalServerError, err
	}
	me, _ := userFrom(r.Context())
	a, err := actorIn(r.Context(), q, me, owners.GroupID)
	if err != nil {
		return owners, a, http.StatusInternalServerError, err
	}
	if !perm.CanSee(a) {
		return owners, a, http.StatusNotFound, errors.New("No such message")
	}
	return owners, a, 0, nil
}

func (s *Server) deleteMessage(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	now := db.Now()
	s.loggedMany(w, r, now, func(qtx *store.Queries) ([]events.Entry, any, int, error) {
		owners, a, status, err := s.messageActor(r, qtx, id)
		if err != nil {
			return nil, nil, status, err
		}
		if owners.Kind != MessageKind || !perm.DeleteMessage(a, perm.Message{AuthorID: owners.AuthorID}) {
			return nil, nil, http.StatusForbidden, errors.New("Not your message")
		}
		gone, err := removeMessage(r.Context(), qtx, id, owners.GroupID, now)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		return gone, gone[0].Payload, http.StatusOK, nil
	})
}

// removeMessage deletes a live message and empties its text. It returns the message_delete event, then the events of
// the replies to it, then those of removeShareComments. The replies are logged again so that their quotes say the
// original is deleted and the log no longer holds its text. The delete handler, a report's Delete action and the
// removal of a user all use it.
func removeMessage(ctx context.Context, qtx *store.Queries, id, groupID string, now int64) ([]events.Entry, error) {
	if err := qtx.DeleteMessage(ctx, store.DeleteMessageParams{DeletedAt: sql.NullInt64{Int64: now, Valid: true}, ID: id}); err != nil {
		return nil, err
	}
	if err := forgetReactions(ctx, qtx, id); err != nil {
		return nil, err
	}
	replies, err := replyEvents(ctx, qtx, id)
	if err != nil {
		return nil, err
	}
	shared, err := removeShareComments(ctx, qtx, store.ListLiveShareCommentsParams{MessageID: sql.NullString{String: id, Valid: true}}, now)
	if err != nil {
		return nil, err
	}
	out := append([]events.Entry{{Kind: "message_delete", Payload: map[string]string{"id": id, "group_id": groupID}}}, replies...)
	return append(out, shared...), nil
}

// replyEvents logs the live replies to a deleted message again, so their quotes say the original is deleted and the
// log no longer holds its text.
func replyEvents(ctx context.Context, qtx *store.Queries, messageID string) ([]events.Entry, error) {
	replies, err := qtx.ListReplyIDs(ctx, sql.NullString{String: messageID, Valid: true})
	if err != nil {
		return nil, err
	}
	var out []events.Entry
	for _, rid := range replies {
		row, err := qtx.GetMessage(ctx, rid)
		if err != nil {
			return nil, err
		}
		m := wireMessage(row)
		out = append(out, events.Entry{Kind: "message", Payload: &m})
	}
	return out, nil
}

// The kinds of message. A joined or added line is a message with no body, so it is in
// order with the messages around it.
const (
	MessageKind = "message"
	JoinedKind  = "joined"
	AddedKind   = "added"
)

// chatLine writes a joined or added line in a group's chat and returns its event. subject is the person added, or ""
// for a joined line.
func chatLine(ctx context.Context, qtx *store.Queries, groupID, kind, author, subject string, now int64) (events.Entry, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return events.Entry{}, err
	}
	if err := qtx.CreateChatLine(ctx, store.CreateChatLineParams{
		ID: id.String(), GroupID: groupID, AuthorID: author, CreatedAt: now, Kind: kind,
		SubjectID: sql.NullString{String: subject, Valid: subject != ""},
	}); err != nil {
		return events.Entry{}, err
	}
	row, err := qtx.GetMessage(ctx, id.String())
	if err != nil {
		return events.Entry{}, err
	}
	m := wireMessage(row)
	return events.Entry{Kind: "message", Payload: &m}, nil
}

func (s *Server) editMessage(w http.ResponseWriter, r *http.Request) {
	clean, ok := readBody(w, r)
	if !ok {
		return
	}
	id, now := r.PathValue("id"), db.Now()
	me, _ := userFrom(r.Context())
	s.logged(w, r, "message", now, func(qtx *store.Queries) (any, int, error) {
		owners, a, status, err := s.messageActor(r, qtx, id)
		if err != nil {
			return nil, status, err
		}
		if owners.Kind != MessageKind || !perm.EditMessage(a, perm.Message{AuthorID: owners.AuthorID, Shared: owners.Shared != 0}) {
			return nil, http.StatusForbidden, errors.New("Not your message")
		}
		if err := qtx.EditMessage(r.Context(), store.EditMessageParams{ID: id, BodyHtml: clean, BodyText: sanitize.Text(clean), EditedAt: sql.NullInt64{Int64: now, Valid: true}}); err != nil {
			return nil, 500, err
		}
		if status, err := recordUses(r.Context(), qtx, "message", id, me.ID, clean); err != nil {
			return nil, status, err
		}
		row, err := qtx.GetMessage(r.Context(), id)
		m := wireMessage(row)
		return &m, http.StatusOK, err
	})
}
