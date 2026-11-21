package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"sweet/internal/db"
	"sweet/internal/events"
	"sweet/internal/perm"
	"sweet/internal/store"
)

// Group is the wire shape of a group as one viewer sees it. It includes the
// viewer's role in the group and the actions they may perform on it.
type Group struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	Visibility  string `json:"visibility"`
	Name        string `json:"name"`
	Description string `json:"description"`
	// Rooms support posts, chat or both. A conversation has chat only.
	Mode      string `json:"mode"`
	CreatedAt int64  `json:"created_at"`
	// Picture is the URL of the room's picture, or null when the tile with the room's initial is shown.
	Picture *string `json:"picture"`
	// LastMessageAt is the time of the group's newest live message, or null.
	// It is computed when the response is built and never stored. The
	// Messages page uses it to order DMs by latest activity.
	LastMessageAt *int64   `json:"last_message_at"`
	Role          string   `json:"role,omitempty"`
	Can           GroupCan `json:"can"`
	// Members is set for a DM only. A DM is named after its members, whether
	// or not they have hidden it.
	Members []User `json:"members,omitempty"`
	// HiddenAt is set while the viewer has hidden this conversation. The
	// conversation is then listed for them under Hidden and nowhere else.
	HiddenAt *int64 `json:"hidden_at,omitempty"`
}

// GroupCan holds the actions the viewer may perform on a group. CreateGroups
// is meaningful on the root group only. It reflects the instance's
// group_creation setting.
type GroupCan struct {
	AddMembers    bool `json:"add_members"`
	RemoveMembers bool `json:"remove_members"`
	SetRoles      bool `json:"set_roles"`
	Transfer      bool `json:"transfer"`
	Rename        bool `json:"rename"`
	SetMode       bool `json:"set_mode"`
	Delete        bool `json:"delete"`
	Leave         bool `json:"leave"`
	CreateGroups  bool `json:"create_groups,omitempty"`
	// ManageInstance is meaningful on the root group only. The owner may edit instance settings.
	ManageInstance bool `json:"manage_instance,omitempty"`
	// ManageRules is meaningful on the root group only. The owner and moderators may write the rules.
	ManageRules bool `json:"manage_rules,omitempty"`
	// ManageWelcome is meaningful on the root group only. The owner and moderators may write the welcome message.
	ManageWelcome bool `json:"manage_welcome,omitempty"`
	// HandleReports is meaningful on the root group only. The owner and moderators read and close reports.
	HandleReports bool `json:"handle_reports,omitempty"`
}

// Settings is the wire shape of the instance's settings. The owner sets them. Everyone can read them,
// signed in or not, because the sign-in and join pages show the community's
// name. OwnerSet is state rather than a setting. It is false until the setup
// link has been used, which gives the owner a verified email address.
type Settings struct {
	GroupCreation string `json:"group_creation"`
	// Name is the community's name. It is empty until the owner sets it during onboarding.
	Name        string `json:"name"`
	Description string `json:"description"`
	OwnerSet    bool   `json:"owner_set"`
}

const (
	maxRoomDescriptionLen = 140
	maxNameLen            = 60
	maxDescriptionLen     = 500
)

func (s *Server) settings(ctx context.Context) (Settings, error) {
	return settingsOf(ctx, s.q())
}

func settingsOf(ctx context.Context, q *store.Queries) (Settings, error) {
	get := func(key, fallback string) (string, error) {
		v, err := q.GetSetting(ctx, key)
		if errors.Is(err, sql.ErrNoRows) {
			return fallback, nil
		}
		return v, err
	}
	var st Settings
	var err error
	if st.GroupCreation, err = get("group_creation", perm.CreationAnyone); err != nil {
		return st, err
	}
	if st.Name, err = get("name", ""); err != nil {
		return st, err
	}
	if st.Description, err = get("description", ""); err != nil {
		return st, err
	}
	// The owner is set once they can sign in: with a verified email address, which is the usual way in, or with a
	// password. Until 2026-11-09 only a password counted, so a setup without one left the community looking unset.
	ownerID, err := q.GetGroupOwnerID(ctx, perm.Root)
	if err == nil {
		acct, err := q.GetAccount(ctx, ownerID)
		if err != nil {
			return st, err
		}
		st.OwnerSet = acct.EmailVerifiedAt.Valid || acct.PasswordHash.Valid
	} else if !errors.Is(err, sql.ErrNoRows) {
		return st, err
	}
	return st, nil
}

// Membership is one user's membership of a group.
type Membership struct {
	GroupID  string `json:"group_id"`
	User     User   `json:"user"`
	Role     string `json:"role"`
	JoinedAt int64  `json:"joined_at"`
	// HiddenAt is set while this user has hidden a conversation. It is sent to that user only.
	HiddenAt *int64 `json:"hidden_at"`
}

func groupFor(a perm.Actor, g Group, st Settings) Group {
	pg := perm.Group{Kind: g.Kind, Visibility: g.Visibility}
	g.Role = a.Role
	g.Can = GroupCan{
		// In the root group, members are added by invite link and nobody is removed (member removal comes with admin tools). Nobody is added to a conversation.
		AddMembers:    perm.AddMembers(a, pg),
		RemoveMembers: perm.RemoveRoomMembers(a, pg),
		SetRoles:      a.Role == perm.Owner,
		Transfer:      a.Role == perm.Owner,
		Rename:        perm.Rename(a, pg),
		SetMode:       perm.SetMode(a, pg),
		Delete:        perm.DeleteGroup(a, pg),
		Leave:         perm.Leave(a, pg),
	}
	if g.Kind == perm.KindRoot {
		g.Can.CreateGroups = perm.CreateGroup(a, st.GroupCreation)
		g.Can.ManageInstance = perm.ManageInstance(a)
		g.Can.ManageRules = perm.ManageRules(a)
		g.Can.ManageWelcome = perm.ManageWelcome(a)
		g.Can.HandleReports = perm.HandleReports(a)
	}
	return g
}

// actorIn returns the user's Actor in one group, with their role there or no
// role. Not being a member is a valid result, not an error.
func actorIn(ctx context.Context, q *store.Queries, u User, groupID string) (perm.Actor, error) {
	row, err := q.GetMembership(ctx, store.GetMembershipParams{GroupID: groupID, UserID: u.ID})
	if errors.Is(err, sql.ErrNoRows) {
		return perm.Actor{ID: u.ID}, nil
	}
	if err != nil {
		return perm.Actor{}, err
	}
	return perm.Actor{ID: u.ID, Role: row.Role}, nil
}

// requireGroup is requireAuth plus a membership check for the group in the
// path. A non-member gets 404, never 403, so that the group's existence is
// not revealed. The group and the actor are put in the context.
func (s *Server) requireGroup(next http.HandlerFunc) http.HandlerFunc {
	return s.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		g, a, status, err := s.groupActor(r, s.q())
		if err != nil {
			writeErr(w, status, err.Error())
			return
		}
		st, err := s.settings(r.Context())
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		next(w, r.WithContext(withGroup(r.Context(), groupFor(a, g, st), a)))
	})
}

// groupActor reads current room access. Write handlers call it inside their transaction.
func (s *Server) groupActor(r *http.Request, q *store.Queries) (Group, perm.Actor, int, error) {
	me, _ := userFrom(r.Context())
	row, err := q.GetGroup(r.Context(), r.PathValue("gid"))
	if errors.Is(err, sql.ErrNoRows) {
		return Group{}, perm.Actor{}, http.StatusNotFound, errors.New("No such room")
	}
	if err != nil {
		return Group{}, perm.Actor{}, http.StatusInternalServerError, err
	}
	a, err := actorIn(r.Context(), q, me, row.ID)
	if err != nil {
		return Group{}, a, http.StatusInternalServerError, err
	}
	if !perm.CanSee(a) {
		return Group{}, a, http.StatusNotFound, errors.New("No such room")
	}
	g, err := wireGroup(r.Context(), q, row)
	if err != nil {
		return Group{}, a, http.StatusInternalServerError, err
	}
	return g, a, 0, nil
}

func (s *Server) listGroups(w http.ResponseWriter, r *http.Request) {
	me, _ := userFrom(r.Context())
	rows, err := s.q().ListMyGroups(r.Context(), me.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	st, err := s.settings(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	out := make([]Group, 0, len(rows))
	for _, row := range rows {
		// The list row is the group row plus the viewer's role. TestRepliesAndEventsMatchTheRow checks that list and fetch produce the same shape.
		g, err := wireGroup(r.Context(), s.q(), store.GetGroupRow{ID: row.ID, Kind: row.Kind, Name: row.Name, Description: row.Description, Mode: row.Mode, Visibility: row.Visibility, CreatedAt: row.CreatedAt, PictureID: row.PictureID, LastMessageAt: row.LastMessageAt})
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		g.HiddenAt = nullInt(row.HiddenAt)
		out = append(out, groupFor(perm.Actor{ID: me.ID, Role: row.Role}, g, st))
	}
	writeJSON(w, http.StatusOK, map[string]any{"groups": out})
}

func (s *Server) getGroup(w http.ResponseWriter, r *http.Request) {
	g, _ := groupFrom(r.Context())
	writeJSON(w, http.StatusOK, g)
}

// createGroup creates a named group with the caller as owner, or a DM, which
// is an unnamed group of the caller and the given users with equal roles.
// When a DM with exactly those users already exists, it is returned with 200
// instead of 201.
func (s *Server) createGroup(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Kind        string   `json:"kind"`
		Visibility  string   `json:"visibility"`
		Name        string   `json:"name"`
		Description string   `json:"description"`
		Mode        string   `json:"mode"`
		Members     []string `json:"members"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 64*1024)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, "Bad request")
		return
	}
	me, _ := userFrom(r.Context())
	now := db.Now()
	switch in.Kind {
	case "", perm.KindGroup:
		in.Description = strings.TrimSpace(in.Description)
		if utf8.RuneCountInString(in.Description) > maxRoomDescriptionLen {
			writeErr(w, http.StatusBadRequest, "A room description can have up to 140 characters")
			return
		}
		in.Name = strings.TrimSpace(in.Name)
		if in.Name == "" || len(in.Name) > 80 {
			writeErr(w, http.StatusBadRequest, "A room needs a name of up to 80 characters")
			return
		}
		if in.Mode == "" {
			in.Mode = perm.ModePosts
		}
		if !validMode(in.Mode) {
			writeErr(w, http.StatusBadRequest, "Mode must be posts, chat or both")
			return
		}
		if in.Visibility == "" {
			in.Visibility = "private"
		}
		if in.Visibility != "private" && in.Visibility != "open" {
			writeErr(w, http.StatusBadRequest, "Visibility must be open or private")
			return
		}
		people := map[string]string{}
		if in.Visibility == "private" {
			for _, uid := range in.Members {
				people[uid] = perm.Member
			}
		}
		people[me.ID] = perm.Owner
		s.createGroupWith(w, r, perm.KindGroup, in.Name, in.Description, in.Mode, in.Visibility, now, people)
	case perm.KindDM:
		if in.Description != "" {
			writeErr(w, http.StatusBadRequest, "Descriptions are for rooms")
			return
		}
		people := map[string]bool{me.ID: true}
		for _, id := range in.Members {
			people[id] = true
		}
		// A conversation has two members. A group with more is a room.
		if len(people) != 2 {
			writeErr(w, http.StatusBadRequest, "A conversation is between two people. For more people, make a room.")
			return
		}
		ids := make([]string, 0, len(people))
		for id := range people {
			ids = append(ids, id)
		}
		s.openConversation(w, r, me, ids, now)
	default:
		writeErr(w, http.StatusBadRequest, "Kind must be group or dm")
	}
}

// openConversation returns the conversation of exactly these two users.
// There is one per pair, keyed by the sorted ids.
// It is found or created inside one transaction, so two concurrent requests
// cannot create two. The viewer is one of the two. If the viewer had hidden
// the conversation, it is unhidden, which produces a membership event. The
// response is the group, with 200 when found or 201 when created.
func (s *Server) openConversation(w http.ResponseWriter, r *http.Request, me User, people []string, now int64) {
	sort.Strings(people)
	key := sql.NullString{String: strings.Join(people, ","), Valid: true}
	id, err := uuid.NewV7()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	gid := id.String()
	ctx := r.Context()
	s.loggedMany(w, r, now, func(qtx *store.Queries) ([]events.Entry, any, int, error) {
		if status, err := allowGroupCreation(r, qtx); err != nil {
			return nil, nil, status, err
		}
		row, err := qtx.GetDMByPeople(ctx, key)
		if err == nil {
			g, err := wireGroup(ctx, qtx, store.GetGroupRow(row))
			if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			m, err := qtx.GetMember(ctx, store.GetMemberParams{GroupID: g.ID, UserID: me.ID})
			if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			var entries []events.Entry
			if m.HiddenAt.Valid {
				if err := qtx.ShowMembership(ctx, store.ShowMembershipParams{GroupID: g.ID, UserID: me.ID}); err != nil {
					return nil, nil, http.StatusInternalServerError, err
				}
				if m, err = qtx.GetMember(ctx, store.GetMemberParams{GroupID: g.ID, UserID: me.ID}); err != nil {
					return nil, nil, http.StatusInternalServerError, err
				}
				entries = append(entries, events.Entry{Kind: "membership", Payload: wireMembership(g.ID, m)})
			}
			return entries, &g, http.StatusOK, nil
		} else if !errors.Is(err, sql.ErrNoRows) {
			return nil, nil, http.StatusInternalServerError, err
		}
		if err := qtx.CreateGroup(ctx, store.CreateGroupParams{ID: gid, Kind: perm.KindDM, Name: "", Mode: perm.ModeChat, CreatedAt: now, PeopleKey: key}); err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		for _, uid := range people {
			if u, err := qtx.GetUser(ctx, uid); errors.Is(err, sql.ErrNoRows) || (err == nil && u.RemovedAt.Valid) {
				return nil, nil, http.StatusBadRequest, errors.New("No such person: " + uid)
			} else if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			if err := qtx.CreateMembership(ctx, store.CreateMembershipParams{GroupID: gid, UserID: uid, Role: perm.Member, JoinedAt: now}); err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
		}
		g, err := qtx.GetGroup(ctx, gid)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		wg, err := wireGroup(ctx, qtx, g)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		entries := []events.Entry{{Kind: "group", Payload: &wg}}
		for _, uid := range people {
			m, err := qtx.GetMember(ctx, store.GetMemberParams{GroupID: gid, UserID: uid})
			if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			entries = append(entries, events.Entry{Kind: "membership", Payload: wireMembership(gid, m)})
		}
		return entries, &wg, http.StatusCreated, nil
	})
}

func validMode(m string) bool { return m == perm.ModePosts || m == perm.ModeChat || m == perm.ModeBoth }

// createGroupWith creates a group and its memberships. The response and the
// events are read back from the rows after the writes. loggedMany
// personalises the response for the creator's role in the new group.
func (s *Server) createGroupWith(w http.ResponseWriter, r *http.Request, kind, name, description, mode, visibility string, now int64, people map[string]string) {
	id, err := uuid.NewV7()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	gid := id.String()
	s.loggedMany(w, r, now, func(qtx *store.Queries) ([]events.Entry, any, int, error) {
		if status, err := allowGroupCreation(r, qtx); err != nil {
			return nil, nil, status, err
		}
		if err := qtx.CreateGroup(r.Context(), store.CreateGroupParams{ID: gid, Kind: kind, Name: name, Description: description, Mode: mode, CreatedAt: now, PeopleKey: sql.NullString{}}); err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		for uid, role := range people {
			if u, err := qtx.GetUser(r.Context(), uid); errors.Is(err, sql.ErrNoRows) || (err == nil && u.RemovedAt.Valid) {
				return nil, nil, http.StatusBadRequest, errors.New("No such person")
			} else if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			if err := qtx.CreateMembership(r.Context(), store.CreateMembershipParams{GroupID: gid, UserID: uid, Role: role, JoinedAt: now}); err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
		}
		if err := qtx.SetRoomVisibility(r.Context(), store.SetRoomVisibilityParams{ID: gid, Visibility: visibility}); err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		if visibility == "open" {
			if err := qtx.AddCommunityToRoom(r.Context(), store.AddCommunityToRoomParams{GroupID: gid, JoinedAt: now}); err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
		}
		// Read back the written rows. The response and the events are built from them.
		row, err := qtx.GetGroup(r.Context(), gid)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		g, err := wireGroup(r.Context(), qtx, row)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		entries := []events.Entry{{Kind: "group", Payload: &g}}
		me, _ := userFrom(r.Context())
		for uid := range people {
			if uid != me.ID {
				added, _, err := memberAddedEvents(r, qtx, gid, me.ID, uid, now)
				if err != nil {
					return nil, nil, http.StatusInternalServerError, err
				}
				entries = append(entries, added...)
				continue
			}
			m, err := qtx.GetMember(r.Context(), store.GetMemberParams{GroupID: gid, UserID: uid})
			if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			entries = append(entries, events.Entry{Kind: "membership", Payload: wireMembership(gid, m)})
		}
		return entries, &g, http.StatusCreated, nil
	})
}

// setGroupPicture sets a room's picture to an uploaded image, or resets it to
// the room's initial with a null image_id. Only the owner may, as with
// renaming (perm.Rename). A conversation has no picture of its own. It shows
// the other member's picture.
func (s *Server) setGroupPicture(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ImageID *string `json:"image_id"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, "Bad request")
		return
	}
	s.logged(w, r, "group", db.Now(), func(qtx *store.Queries) (any, int, error) {
		g, a, status, err := s.groupActor(r, qtx)
		if err != nil {
			return nil, status, err
		}
		if !perm.Rename(a, perm.Group{Kind: g.Kind, Visibility: g.Visibility}) {
			return nil, http.StatusForbidden, errors.New("Not allowed")
		}

		pic, status, err := pictureImage(r.Context(), qtx, in.ImageID, a.ID)
		if err != nil {
			return nil, status, err
		}
		if err := qtx.SetGroupPicture(r.Context(), store.SetGroupPictureParams{PictureID: pic, ID: g.ID}); err != nil {
			return nil, http.StatusInternalServerError, err
		}
		row, err := qtx.GetGroup(r.Context(), g.ID)
		if err != nil {
			return nil, http.StatusInternalServerError, err
		}
		updated, err := wireGroup(r.Context(), qtx, row)
		return &updated, http.StatusOK, err
	})
}

// updateGroup sets a group's name, description and mode.
func (s *Server) updateGroup(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
		Mode        *string `json:"mode"`
		Visibility  *string `json:"visibility"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, "Bad request")
		return
	}
	if in.Visibility != nil {
		writeErr(w, http.StatusBadRequest, "A room’s visibility cannot be changed")
		return
	}
	if in.Name != nil {
		name := strings.TrimSpace(*in.Name)
		if name == "" || len(name) > 80 {
			writeErr(w, http.StatusBadRequest, "A room needs a name of up to 80 characters")
			return
		}
		in.Name = &name
	}
	if in.Description != nil {
		description := strings.TrimSpace(*in.Description)
		if utf8.RuneCountInString(description) > maxRoomDescriptionLen {
			writeErr(w, http.StatusBadRequest, "A room description can have up to 140 characters")
			return
		}
		in.Description = &description
	}
	if in.Mode != nil && !validMode(*in.Mode) {
		writeErr(w, http.StatusBadRequest, "Mode must be posts, chat or both")
		return
	}
	s.logged(w, r, "group", db.Now(), func(qtx *store.Queries) (any, int, error) {
		g, a, status, err := s.groupActor(r, qtx)
		if err != nil {
			return nil, status, err
		}
		pg := perm.Group{Kind: g.Kind, Visibility: g.Visibility}
		if in.Name != nil {
			if !perm.Rename(a, pg) {
				return nil, http.StatusForbidden, errors.New("Not allowed")
			}
			g.Name = *in.Name
		}
		if in.Description != nil {
			if !perm.Rename(a, pg) {
				return nil, http.StatusForbidden, errors.New("Not allowed")
			}
			g.Description = *in.Description
		}
		if in.Mode != nil {
			if g.Kind == perm.KindDM {
				return nil, http.StatusBadRequest, errors.New("A conversation is chat only")
			}
			if !perm.SetMode(a, pg) {
				return nil, http.StatusForbidden, errors.New("Not allowed")
			}
			g.Mode = *in.Mode
		}

		if err := qtx.UpdateGroup(r.Context(), store.UpdateGroupParams{Name: g.Name, Description: g.Description, Mode: g.Mode, ID: g.ID}); err != nil {
			return nil, http.StatusInternalServerError, err
		}
		row, err := qtx.GetGroup(r.Context(), g.ID)
		if err != nil {
			return nil, http.StatusInternalServerError, err
		}
		updated, err := wireGroup(r.Context(), qtx, row)
		return &updated, http.StatusOK, err
	})
}

func (s *Server) deleteGroup(w http.ResponseWriter, r *http.Request) {
	now := db.Now()
	s.loggedMany(w, r, now, func(qtx *store.Queries) ([]events.Entry, any, int, error) {
		g, a, status, err := s.groupActor(r, qtx)
		if err != nil {
			return nil, nil, status, err
		}
		if !perm.DeleteGroup(a, perm.Group{Kind: g.Kind, Visibility: g.Visibility}) {
			return nil, nil, http.StatusForbidden, errors.New("Not allowed")
		}

		gone, err := removeGroup(r.Context(), qtx, g.ID, now)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		return gone, gone[0].Payload, http.StatusOK, nil
	})
}

// removeGroup deletes a room and returns its deletion and each member’s removal. The room's row stays with its name
// emptied, so the rows that point at it stay valid. Its posts, comments and messages are deleted and their text is
// emptied. Their reactions, and the room's memberships, notifications and read markers, are deleted, and so are their
// events in the event log. The comments of the shares whose messages were in the room go through removeShareComments,
// with their events, because such a comment can be on a post that has moved to another group. The owner's delete, a
// last member leaving and the removal of a room's only member all use it.
func removeGroup(ctx context.Context, qtx *store.Queries, id string, now int64) ([]events.Entry, error) {
	members, err := qtx.ListMembers(ctx, id)
	if err != nil {
		return nil, err
	}
	at := sql.NullInt64{Int64: now, Valid: true}
	if err := qtx.ForgetGroupEvents(ctx, id); err != nil {
		return nil, err
	}
	if err := qtx.DeleteGroupReactions(ctx, id); err != nil {
		return nil, err
	}
	if err := qtx.DeleteGroup(ctx, store.DeleteGroupParams{DeletedAt: at, ID: id}); err != nil {
		return nil, err
	}
	if err := qtx.DeleteGroupComments(ctx, store.DeleteGroupCommentsParams{DeletedAt: at, GroupID: id}); err != nil {
		return nil, err
	}
	if err := qtx.DeleteGroupPosts(ctx, store.DeleteGroupPostsParams{DeletedAt: at, GroupID: id}); err != nil {
		return nil, err
	}
	shared, err := removeShareComments(ctx, qtx, store.ListLiveShareCommentsParams{GroupID: sql.NullString{String: id, Valid: true}}, now)
	if err != nil {
		return nil, err
	}
	if err := qtx.DeleteGroupMessages(ctx, store.DeleteGroupMessagesParams{DeletedAt: at, GroupID: id}); err != nil {
		return nil, err
	}
	if err := qtx.DeleteGroupNotifications(ctx, id); err != nil {
		return nil, err
	}
	if err := qtx.DeleteGroupMarkers(ctx, id); err != nil {
		return nil, err
	}
	if err := qtx.DeleteGroupMemberships(ctx, id); err != nil {
		return nil, err
	}
	entries := []events.Entry{{Kind: "group_delete", Payload: map[string]string{"id": id}}}
	for _, member := range members {
		entries = append(entries, events.Entry{Kind: "membership_delete", Payload: map[string]string{"group_id": id, "user_id": member.ID}})
	}
	return append(entries, shared...), nil
}

func (s *Server) listMembers(w http.ResponseWriter, r *http.Request) {
	g, _ := groupFrom(r.Context())
	rows, err := s.q().ListMembers(r.Context(), g.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	viewer, _ := userFrom(r.Context())
	out := make([]Membership, 0, len(rows))
	for _, row := range rows {
		m := wireMembership(g.ID, store.GetMemberRow(row))
		// Whether a user has hidden a conversation is sent to that user only.
		if m.User.ID != viewer.ID {
			m.HiddenAt = nil
		}
		out = append(out, m)
	}
	writeJSON(w, http.StatusOK, map[string]any{"members": out})
}

func (s *Server) addMember(w http.ResponseWriter, r *http.Request) {
	var in struct {
		UserID string `json:"user_id"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, "Bad request")
		return
	}
	now := db.Now()
	s.loggedMany(w, r, now, func(qtx *store.Queries) ([]events.Entry, any, int, error) {
		g, a, status, err := s.groupActor(r, qtx)
		if err != nil {
			return nil, nil, status, err
		}
		if !perm.AddMembers(a, perm.Group{Kind: g.Kind, Visibility: g.Visibility}) || g.Kind == perm.KindRoot {
			return nil, nil, http.StatusForbidden, errors.New("Not allowed")
		}

		if u, err := qtx.GetUser(r.Context(), in.UserID); errors.Is(err, sql.ErrNoRows) || (err == nil && u.RemovedAt.Valid) {
			return nil, nil, http.StatusNotFound, errors.New("No such person")
		} else if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		if err := qtx.CreateMembership(r.Context(), store.CreateMembershipParams{GroupID: g.ID, UserID: in.UserID, Role: perm.Member, JoinedAt: now}); err != nil {
			if db.IsUniqueViolation(err) {
				return nil, nil, http.StatusConflict, errors.New("Already a member")
			}
			return nil, nil, http.StatusInternalServerError, err
		}
		entries, m, err := memberAddedEvents(r, qtx, g.ID, a.ID, in.UserID, now)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		return entries, m, http.StatusCreated, nil
	})
}

// memberAddedEvents builds the membership event, chat line and notification after a private room member is added.
func memberAddedEvents(r *http.Request, q *store.Queries, gid, actorID, userID string, now int64) ([]events.Entry, Membership, error) {
	row, err := q.GetMember(r.Context(), store.GetMemberParams{GroupID: gid, UserID: userID})
	if err != nil {
		return nil, Membership{}, err
	}
	m := wireMembership(gid, row)
	line, err := chatLine(r.Context(), q, gid, AddedKind, actorID, userID, now)
	if err != nil {
		return nil, Membership{}, err
	}
	entries := []events.Entry{{Kind: "membership", Payload: m}, line}
	told, err := notify(r, q, NotifyAdded, userID, actorID, gid, nil, now)
	if err != nil {
		return nil, Membership{}, err
	}
	if told != nil {
		entries = append(entries, *told)
	}
	return entries, m, nil
}

// setMemberRole lets the group's owner set a member's role to member or
// moderator, or transfer ownership.
func (s *Server) setMemberRole(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Role string `json:"role"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, "Bad request")
		return
	}
	if in.Role != perm.Member && in.Role != perm.Moderator && in.Role != perm.Owner {
		writeErr(w, http.StatusBadRequest, "Role must be member, moderator or owner")
		return
	}
	me, _ := userFrom(r.Context())
	uid := r.PathValue("uid")
	now := db.Now()
	s.loggedMany(w, r, now, func(qtx *store.Queries) ([]events.Entry, any, int, error) {
		g, a, status, err := s.groupActor(r, qtx)
		if err != nil {
			return nil, nil, status, err
		}

		target, err := actorIn(r.Context(), qtx, User{ID: uid}, g.ID)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		if !perm.CanSee(target) {
			return nil, nil, http.StatusNotFound, errors.New("Not a member")
		}
		// member reads a membership back after its role was written. It is the same row with the new role and the original joined time.
		member := func(userID string) (Membership, error) {
			row, err := qtx.GetMember(r.Context(), store.GetMemberParams{GroupID: g.ID, UserID: userID})
			return wireMembership(g.ID, row), err
		}
		if in.Role == perm.Owner {
			// Ownership transfer. The target becomes owner and the current owner becomes a moderator. Two memberships change.
			if !perm.Transfer(a, target) {
				return nil, nil, http.StatusForbidden, errors.New("Not allowed")
			}
			if err := qtx.SetMembershipRole(r.Context(), store.SetMembershipRoleParams{Role: perm.Owner, GroupID: g.ID, UserID: uid}); err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			if err := qtx.SetMembershipRole(r.Context(), store.SetMembershipRoleParams{Role: perm.Moderator, GroupID: g.ID, UserID: me.ID}); err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			newOwner, err := member(uid)
			if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			oldOwner, err := member(me.ID)
			if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			return []events.Entry{{Kind: "membership", Payload: newOwner}, {Kind: "membership", Payload: oldOwner}}, newOwner, http.StatusOK, nil
		}
		if !perm.SetRole(a, target, in.Role) {
			return nil, nil, http.StatusForbidden, errors.New("Not allowed")
		}
		if err := qtx.SetMembershipRole(r.Context(), store.SetMembershipRoleParams{Role: in.Role, GroupID: g.ID, UserID: uid}); err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		m, err := member(uid)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		return []events.Entry{{Kind: "membership", Payload: m}}, m, http.StatusOK, nil
	})
}

// removeMember lets staff remove any member except the owner, and lets any
// member remove themselves, which is leaving. Neither applies to the root
// group.
func (s *Server) removeMember(w http.ResponseWriter, r *http.Request) {
	uid := r.PathValue("uid")
	me, _ := userFrom(r.Context())
	s.loggedMany(w, r, db.Now(), func(qtx *store.Queries) ([]events.Entry, any, int, error) {
		g, a, status, err := s.groupActor(r, qtx)
		if err != nil {
			return nil, nil, status, err
		}

		target, err := actorIn(r.Context(), qtx, User{ID: uid}, g.ID)
		if err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		if !perm.CanSee(target) {
			return nil, nil, http.StatusNotFound, errors.New("Not a member")
		}
		pg := perm.Group{Kind: g.Kind, Visibility: g.Visibility}
		allowed := false
		if uid == me.ID {
			allowed = perm.Leave(a, pg)
		} else {
			allowed = perm.RemoveRoomMembers(a, pg) && target.Role != perm.Owner
		}
		if !allowed {
			return nil, nil, http.StatusForbidden, errors.New("Not allowed")
		}
		if g.Kind == perm.KindDM {
			// Leaving a conversation hides it. The membership row remains, hidden_at
			// is set, and opening the conversation again unhides it.
			if err := qtx.HideMembership(r.Context(), store.HideMembershipParams{HiddenAt: sql.NullInt64{Int64: db.Now(), Valid: true}, GroupID: g.ID, UserID: uid}); err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			m, err := qtx.GetMember(r.Context(), store.GetMemberParams{GroupID: g.ID, UserID: uid})
			if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			// The response is the membership too, so the user's own page lists the conversation under Hidden immediately.
			mm := wireMembership(g.ID, m)
			return []events.Entry{{Kind: "membership", Payload: mm}}, mm, http.StatusOK, nil
		}
		if _, err := qtx.DeleteMembership(r.Context(), store.DeleteMembershipParams{GroupID: g.ID, UserID: uid}); err != nil {
			return nil, nil, http.StatusInternalServerError, err
		}
		gone := map[string]string{"group_id": g.ID, "user_id": uid}
		entries := []events.Entry{{Kind: "membership_delete", Payload: gone}}
		// A group whose last member leaves is deleted.
		if n, err := qtx.CountMembers(r.Context(), g.ID); err != nil {
			return nil, nil, http.StatusInternalServerError, err
		} else if n == 0 {
			gone, err := removeGroup(r.Context(), qtx, g.ID, db.Now())
			if err != nil {
				return nil, nil, http.StatusInternalServerError, err
			}
			entries = append(entries, gone...)
		}
		return entries, nil, http.StatusNoContent, nil
	})
}

// getSettings and setSettings read and write the instance's settings. Only
// the root group's owner may write them.
func (s *Server) getSettings(w http.ResponseWriter, r *http.Request) {
	st, err := s.settings(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) setSettings(w http.ResponseWriter, r *http.Request) {
	var in Settings
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeErr(w, http.StatusBadRequest, "Bad request")
		return
	}
	if in.GroupCreation != perm.CreationAnyone && in.GroupCreation != perm.CreationStaff {
		writeErr(w, http.StatusBadRequest, "Who can create rooms must be anyone or staff")
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Description = strings.TrimSpace(in.Description)
	if in.Name == "" {
		writeErr(w, http.StatusBadRequest, "The community needs a name")
		return
	}
	if utf8.RuneCountInString(in.Name) > maxNameLen {
		writeErr(w, http.StatusBadRequest, "The name is too long")
		return
	}
	if utf8.RuneCountInString(in.Description) > maxDescriptionLen {
		writeErr(w, http.StatusBadRequest, "The description is too long")
		return
	}
	s.logged(w, r, "settings", db.Now(), func(qtx *store.Queries) (any, int, error) {
		for key, value := range map[string]string{"group_creation": in.GroupCreation, "name": in.Name, "description": in.Description} {
			if err := qtx.SetSetting(r.Context(), store.SetSettingParams{Key: key, Value: value}); err != nil {
				return nil, http.StatusInternalServerError, err
			}
		}
		// Read the settings back from the rows. The event payload is built from them.
		st, err := settingsOf(r.Context(), qtx)
		return st, http.StatusOK, err
	})
}

// allowGroupCreation reads the current community role and room creation policy.
func allowGroupCreation(r *http.Request, q *store.Queries) (int, error) {
	me, _ := userFrom(r.Context())
	root, err := actorIn(r.Context(), q, me, perm.Root)
	if err != nil {
		return http.StatusInternalServerError, err
	}
	st, err := settingsOf(r.Context(), q)
	if err != nil {
		return http.StatusInternalServerError, err
	}
	if !perm.CreateGroup(root, st.GroupCreation) {
		return http.StatusForbidden, errors.New("Not allowed")
	}
	return 0, nil
}
