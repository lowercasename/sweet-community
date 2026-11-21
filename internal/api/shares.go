package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"slices"

	"github.com/google/uuid"

	"sweet/internal/db"
	"sweet/internal/events"
	"sweet/internal/perm"
	"sweet/internal/store"
)

// sharePost shares a post in one of the chats that perm.ShareDestinations allows. One transaction writes a message
// with no body in that chat, a comment with no body on the post, and the share that links them. The message notifies
// the chat like any other message. The comment notifies nobody, and it does not make the sharer follow the post
// (ListPostFollowers). The response holds both, each with the sharer's can flags.
func (s *Server) sharePost(w http.ResponseWriter, r *http.Request) {
	postID := r.PathValue("id")
	var in struct {
		GroupID string `json:"group_id"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.GroupID == "" {
		writeErr(w, http.StatusBadRequest, "Bad request")
		return
	}
	messageID, err := uuid.NewV7()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	commentID, err := uuid.NewV7()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	author, _ := userFrom(r.Context())
	now := db.Now()
	s.loggedMany(w, r, now, func(qtx *store.Queries) ([]events.Entry, any, int, error) {
		ctx := r.Context()
		owners, sourceActor, status, err := s.postActor(r, qtx, postID)
		if err != nil {
			return nil, nil, status, err
		}
		source, err := qtx.GetGroup(ctx, owners.GroupID)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		home, err := qtx.GetGroup(ctx, perm.Root)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		allowed := perm.ShareDestinations(perm.Group{Kind: source.Kind, Visibility: source.Visibility, Mode: source.Mode}, source.ID, home.Mode)
		if !slices.Contains(allowed, in.GroupID) {
			return nil, nil, http.StatusForbidden, errors.New("This post cannot be shared in that chat")
		}
		dest, err := qtx.GetGroup(ctx, in.GroupID)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		destActor, err := actorIn(ctx, qtx, author, dest.ID)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		if !perm.Write(sourceActor) || !perm.Write(destActor) {
			return nil, nil, http.StatusForbidden, errors.New("Not allowed")
		}

		if err := qtx.CreateMessage(ctx, store.CreateMessageParams{ID: messageID.String(), GroupID: dest.ID, AuthorID: author.ID, CreatedAt: now}); err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		if err := qtx.CreateComment(ctx, store.CreateCommentParams{ID: commentID.String(), PostID: postID, AuthorID: author.ID, CreatedAt: now}); err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		if err := qtx.CreateShare(ctx, store.CreateShareParams{MessageID: messageID.String(), CommentID: commentID.String(), PostID: postID}); err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		messageRow, err := qtx.GetMessage(ctx, messageID.String())
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		commentRow, err := qtx.GetComment(ctx, commentID.String())
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		m, c := wireMessage(messageRow), wireComment(commentRow)
		told, err := notifyMessage(r, qtx, Group{ID: dest.ID, Kind: dest.Kind}, author.ID, "", m.ID, "", now)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		entries := append([]events.Entry{{Kind: "message", Payload: &m}, {Kind: "comment", Payload: &c}}, told...)
		response := map[string]any{"message": forViewer(destActor, &m, Settings{}), "comment": forViewer(sourceActor, &c, Settings{})}
		return entries, response, http.StatusCreated, nil
	})
}

// removeShareComments deletes the live comments of the shares whose messages are being deleted: one message, or
// every message in a group. Pass one of messageID and groupID. A comment may be on a post in another group. It returns
// their comment_delete events.
func removeShareComments(ctx context.Context, qtx *store.Queries, messageID, groupID string, now int64) ([]events.Entry, error) {
	rows, err := qtx.ListLiveShareComments(ctx, store.ListLiveShareCommentsParams{
		MessageID: sql.NullString{String: messageID, Valid: messageID != ""},
		GroupID:   sql.NullString{String: groupID, Valid: groupID != ""},
	})
	if err != nil {
		return nil, err
	}
	var out []events.Entry
	for _, c := range rows {
		gone, err := removeComment(ctx, qtx, c.ID, c.PostID, c.GroupID, now)
		if err != nil {
			return nil, err
		}
		out = append(out, gone...)
	}
	return out, nil
}
