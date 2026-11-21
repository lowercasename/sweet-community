package perm

import "testing"

// One case per (actor, action) pair. Each actor's role is their role in the
// group the resource is in. "outsider" is not a member of that group.
func TestRules(t *testing.T) {
	owner := Actor{ID: "owner", Role: Owner}
	mod := Actor{ID: "mod", Role: Moderator}
	kit := Actor{ID: "kit", Role: Member}
	mo := Actor{ID: "mo", Role: Member}
	jo := Actor{ID: "jo", Role: Member}
	outsider := Actor{ID: "out"}

	kitsPost := Post{AuthorID: "kit"}
	mosComment := Comment{AuthorID: "mo", PostAuthorID: "kit"} // mo's comment on kit's post
	mosMessage := Message{AuthorID: "mo"}
	root := Group{Kind: KindRoot}
	club := Group{Kind: KindGroup}

	cases := []struct {
		name string
		got  bool
		want bool
	}{
		{"member sees", CanSee(kit), true},
		{"outsider sees nothing", CanSee(outsider), false},
		{"outsider writes nothing", Write(outsider), false},
		{"member writes", Write(kit), true},

		{"author moves public post", MovePost(kit, kitsPost, "open"), true},
		{"author cannot move private post", MovePost(kit, kitsPost, "private"), false},
		{"moderator cannot move another author's post", MovePost(mod, kitsPost, "open"), false},
		{"former author cannot move post", MovePost(Actor{ID: "kit"}, kitsPost, "open"), false},
		{"Home is a destination", PostDestination(kit, root), true},
		{"open room is a destination", PostDestination(kit, Group{Kind: KindGroup, Visibility: "open"}), true},
		{"private room is not a destination", PostDestination(kit, club), false},
		{"conversation is not a destination", PostDestination(kit, Group{Kind: KindDM, Visibility: "open"}), false},
		{"outsider cannot use destination", PostDestination(outsider, root), false},
		{"author edits own post", EditPost(kit, kitsPost), true},
		{"member edits another's post", EditPost(mo, kitsPost), false},
		{"owner edits another's post", EditPost(owner, kitsPost), false},
		{"moderator edits another's post", EditPost(mod, kitsPost), false},
		{"outsider edits a post of theirs elsewhere", EditPost(Actor{ID: "kit"}, kitsPost), false},

		{"author deletes own post", DeletePost(kit, kitsPost), true},
		{"member deletes another's post", DeletePost(mo, kitsPost), false},
		{"owner deletes any post", DeletePost(owner, kitsPost), true},
		{"moderator deletes any post", DeletePost(mod, kitsPost), true},
		{"outsider deletes nothing", DeletePost(outsider, kitsPost), false},

		{"author edits own comment", EditComment(mo, mosComment), true},
		{"author cannot edit the comment that records a share", EditComment(mo, Comment{AuthorID: "mo", PostAuthorID: "kit", Shared: true}), false},
		{"author cannot edit a message that shares a post", EditMessage(mo, Message{AuthorID: "mo", Shared: true}), false},
		{"author deletes own message that shares a post", DeleteMessage(mo, Message{AuthorID: "mo", Shared: true}), true},
		{"post author edits a comment on their post", EditComment(kit, mosComment), false},
		{"owner edits a comment", EditComment(owner, mosComment), false},

		{"author deletes own comment", DeleteComment(mo, mosComment), true},
		{"post author deletes a comment on their post", DeleteComment(kit, mosComment), true},
		{"bystander deletes a comment", DeleteComment(jo, mosComment), false},
		{"owner deletes any comment", DeleteComment(owner, mosComment), true},
		{"moderator deletes any comment", DeleteComment(mod, mosComment), true},

		{"author deletes own message", DeleteMessage(mo, mosMessage), true},
		{"member deletes another's message", DeleteMessage(jo, mosMessage), false},
		{"owner deletes any message", DeleteMessage(owner, mosMessage), true},
		{"moderator deletes any message", DeleteMessage(mod, mosMessage), true},

		{"root member creates a group", CreateGroup(kit, CreationAnyone), true},
		{"non-member creates nothing", CreateGroup(outsider, CreationAnyone), false},
		{"member creates when staff only", CreateGroup(kit, CreationStaff), false},
		{"moderator creates when staff only", CreateGroup(mod, CreationStaff), true},
		{"owner manages the instance", ManageInstance(owner), true},
		{"moderator manages the instance", ManageInstance(mod), false},

		{"member reports another's post", Report(mo, kitsPost.AuthorID), true},
		{"author reports own post", Report(kit, kitsPost.AuthorID), false},
		{"moderator reports a post", Report(mod, kitsPost.AuthorID), true},
		{"outsider reports a post", Report(outsider, kitsPost.AuthorID), false},
		{"owner handles reports", HandleReports(owner), true},
		{"moderator handles reports", HandleReports(mod), true},
		{"member handles reports", HandleReports(kit), false},
		{"owner handles another author's report", HandleReport(owner, kit.ID), true},
		{"moderator handles another author's report", HandleReport(mod, kit.ID), true},
		{"owner cannot handle their own report", HandleReport(owner, owner.ID), false},
		{"moderator cannot handle their own report", HandleReport(mod, mod.ID), false},
		{"member cannot handle reports", HandleReport(kit, mo.ID), false},
		{"report without an author is not disclosed", HandleReport(owner, ""), false},
		{"owner writes the welcome message", ManageWelcome(owner), true},
		{"moderator writes the welcome message", ManageWelcome(mod), true},
		{"member writes the welcome message", ManageWelcome(kit), false},
		{"member of a room opens a reported item", OpenReported(kit, club), true},
		{"outsider opens a reported item", OpenReported(outsider, club), false},
		{"member of a conversation opens a reported item", OpenReported(kit, Group{Kind: KindDM}), false},

		{"owner deletes another's post by role", ByRole(owner, func(a Actor) bool { return DeletePost(a, kitsPost) }), true},
		{"moderator deletes another's post by role", ByRole(mod, func(a Actor) bool { return DeletePost(a, kitsPost) }), true},
		{"author deletes own post, not by role", ByRole(kit, func(a Actor) bool { return DeletePost(a, kitsPost) }), false},
		{"post author deletes a comment on their post, not by role", ByRole(kit, func(a Actor) bool { return DeleteComment(a, mosComment) }), false},
		{"moderator deletes own post, not by role", ByRole(Actor{ID: "kit", Role: Moderator}, func(a Actor) bool { return DeletePost(a, kitsPost) }), false},
		{"member cannot delete, so not by role", ByRole(mo, func(a Actor) bool { return DeletePost(a, kitsPost) }), false},

		{"owner hands over to a member", Transfer(owner, kit), true},
		{"owner hands over to a moderator", Transfer(owner, mod), true},
		{"owner hands over to self", Transfer(owner, owner), false},
		{"owner hands over to an outsider", Transfer(owner, outsider), false},
		{"moderator hands over", Transfer(mod, kit), false},

		{"owner sets a room's mode", SetMode(owner, club), true},
		{"member cannot set a room's mode", SetMode(kit, club), false},
		{"moderator cannot set a room's mode", SetMode(mod, club), false},
		{"owner sets the root's mode", SetMode(owner, root), true},
		{"owner sets a dm's mode", SetMode(owner, Group{Kind: KindDM}), false},
		{"owner renames a dm", Rename(owner, Group{Kind: KindDM}), false},

		{"owner adds members", AddMembers(owner, club), true},
		{"moderator adds members", AddMembers(mod, club), true},
		{"member adds members", AddMembers(kit, club), false},
		{"moderator invites", Invite(mod), true},
		{"owner removes a member from the instance", RemoveFromInstance(owner, kit), true},
		{"owner removes a moderator", RemoveFromInstance(owner, mod), true},
		{"moderator removes a member", RemoveFromInstance(mod, kit), true},
		{"moderator removes a moderator", RemoveFromInstance(mod, Actor{ID: "mod2", Role: Moderator}), false},
		{"member removes someone", RemoveFromInstance(kit, mo), false},
		{"member removes themselves", RemoveFromInstance(kit, kit), true},
		{"moderator removes themselves", RemoveFromInstance(mod, mod), true},
		{"owner removes themselves", RemoveFromInstance(owner, owner), false},
		{"moderator removes the owner", RemoveFromInstance(mod, owner), false},
		{"nobody removes an outsider", RemoveFromInstance(owner, outsider), false},
		{"member invites", Invite(kit), false},
		{"nobody adds to a conversation", AddMembers(kit, Group{Kind: KindDM}), false},
		{"staff neither", AddMembers(owner, Group{Kind: KindDM}), false},
		{"a person steps out of a conversation", Leave(kit, Group{Kind: KindDM}), true},
		{"moderator removes private room members", RemoveRoomMembers(mod, club), true},
		{"member removes private room members", RemoveRoomMembers(kit, club), false},
		{"owner cannot add open room members", AddMembers(owner, Group{Kind: KindGroup, Visibility: "open"}), false},
		{"owner cannot remove open room members", RemoveRoomMembers(owner, Group{Kind: KindGroup, Visibility: "open"}), false},
		{"member cannot leave an open room", Leave(kit, Group{Kind: KindGroup, Visibility: "open"}), false},

		{"owner makes a member moderator", SetRole(owner, kit, Moderator), true},
		{"owner makes a moderator member", SetRole(owner, mod, Member), true},
		{"owner makes someone owner", SetRole(owner, kit, Owner), false},
		{"owner changes own role", SetRole(owner, owner, Member), false},
		{"moderator sets a role", SetRole(mod, kit, Moderator), false},

		{"owner renames a group", Rename(owner, club), true},
		{"moderator renames a group", Rename(mod, club), false},
		{"owner renames the root", Rename(owner, root), false},
		{"owner deletes a group", DeleteGroup(owner, club), true},
		{"owner deletes the root", DeleteGroup(owner, root), false},

		{"member leaves a group", Leave(kit, club), true},
		{"moderator leaves a group", Leave(mod, club), true},
		{"owner leaves a group", Leave(owner, club), false},
		{"member leaves the root", Leave(kit, root), false},
	}
	for _, c := range cases {
		if c.got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, c.got, c.want)
		}
	}
}

func TestPinAndEditMessage(t *testing.T) {
	for _, tc := range []struct {
		role, id  string
		pin, edit bool
	}{
		{"", "author", false, false}, {Member, "author", false, true}, {Member, "other", false, false},
		{Moderator, "author", true, true}, {Moderator, "other", true, false}, {Owner, "other", true, false},
	} {
		a := Actor{ID: tc.id, Role: tc.role}
		if PinPost(a) != tc.pin || EditMessage(a, Message{AuthorID: "author"}) != tc.edit {
			t.Errorf("permissions for %+v", tc)
		}
	}
}

// The chats a post can be shared in, in menu order, for each kind of source group and each chat setting.
func TestShareDestinations(t *testing.T) {
	cases := []struct {
		name     string
		source   Group
		homeMode string
		want     []string
	}{
		{"Home post", Group{Kind: KindRoot, Mode: ModeBoth}, ModeBoth, []string{Root}},
		{"Home post with Home chat off", Group{Kind: KindRoot, Mode: ModePosts}, ModePosts, nil},
		{"open room post", Group{Kind: KindGroup, Visibility: "open", Mode: ModeBoth}, ModeBoth, []string{Root, "room"}},
		{"open room post with Home chat off", Group{Kind: KindGroup, Visibility: "open", Mode: ModeBoth}, ModePosts, []string{"room"}},
		{"open room post in a posts-only room", Group{Kind: KindGroup, Visibility: "open", Mode: ModePosts}, ModeBoth, []string{Root}},
		{"private room post", Group{Kind: KindGroup, Visibility: "private", Mode: ModeBoth}, ModeBoth, []string{"room"}},
		{"private room post in a posts-only room", Group{Kind: KindGroup, Visibility: "private", Mode: ModePosts}, ModeBoth, nil},
		{"conversation", Group{Kind: KindDM, Mode: ModeChat}, ModeBoth, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := ShareDestinations(c.source, "room", c.homeMode)
			if len(got) != len(c.want) {
				t.Fatalf("got %v, want %v", got, c.want)
			}
			for i := range got {
				if got[i] != c.want[i] {
					t.Fatalf("got %v, want %v", got, c.want)
				}
			}
		})
	}
}
