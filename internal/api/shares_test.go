package api

import (
	"fmt"
	"slices"
	"testing"

	"sweet/internal/perm"
)

// shareFixture is a community with two members and helpers for the share tests.
type shareFixture struct {
	t               *testing.T
	owner, kit, mo  *client
	ownerID, kitID  string
	moID            string
	registerAnother func(name string) (*client, string)
}

func newShareFixture(t *testing.T) shareFixture {
	ts, owner := newTestServer(t)
	kit, kitID := registerMember(t, ts, owner, "kit")
	mo, moID := registerMember(t, ts, owner, "mo")
	ownerID := owner.mustStatus(200, "GET", "/api/me", nil)["id"].(string)
	return shareFixture{t: t, owner: owner, kit: kit, mo: mo, ownerID: ownerID, kitID: kitID, moID: moID,
		registerAnother: func(name string) (*client, string) { return registerMember(t, ts, owner, name) }}
}

func (f shareFixture) room(c *client, name, visibility, mode string) string {
	return c.mustStatus(201, "POST", "/api/groups", map[string]string{"name": name, "visibility": visibility, "mode": mode})["id"].(string)
}

func (f shareFixture) post(c *client, groupID, text string) string {
	return c.mustStatus(201, "POST", "/api/groups/"+groupID+"/posts", map[string]string{"body_html": "<p>" + text + "</p>"})["id"].(string)
}

// share shares a post and returns the message and the comment.
func (f shareFixture) share(c *client, postID, groupID string) (map[string]any, map[string]any) {
	f.t.Helper()
	res := c.mustStatus(201, "POST", "/api/posts/"+postID+"/share", map[string]string{"group_id": groupID})
	return res["message"].(map[string]any), res["comment"].(map[string]any)
}

// ids lists the IDs of the items in a list response, in its order.
func ids(list map[string]any, key string) []string {
	var out []string
	for _, x := range list[key].([]any) {
		out = append(out, x.(map[string]any)["id"].(string))
	}
	return out
}

func find(list map[string]any, key, id string) map[string]any {
	for _, x := range list[key].([]any) {
		if m := x.(map[string]any); m["id"] == id {
			return m
		}
	}
	return nil
}

func shareIn(post map[string]any) []string {
	var out []string
	for _, g := range post["share_in"].([]any) {
		out = append(out, g.(string))
	}
	return out
}

func TestSharingAPostCreatesALinkedMessageAndComment(t *testing.T) {
	f := newShareFixture(t)
	room := f.room(f.kit, "Wool", "open", "both")
	pid := f.post(f.mo, room, "A post about wool")
	if got := shareIn(f.kit.mustStatus(200, "GET", "/api/posts/"+pid, nil)); !slices.Equal(got, []string{perm.Root, room}) {
		t.Fatalf("share_in: %v", got)
	}

	msg, com := f.share(f.kit, pid, perm.Root)
	if msg["share"].(map[string]any)["post_id"] != pid || msg["group_id"] != perm.Root || msg["body_html"] != "" {
		t.Fatalf("shared message: %v", msg)
	}
	if s := com["share"].(map[string]any); s["message_id"] != msg["id"] || s["group_id"] != perm.Root || com["post_id"] != pid {
		t.Fatalf("share comment: %v", com)
	}
	// The list responses carry the same share, and neither item can be edited.
	listed := find(f.kit.mustStatus(200, "GET", rootPath+"/messages", nil), "messages", msg["id"].(string))
	if listed == nil || listed["share"].(map[string]any)["post_id"] != pid || listed["can"].(map[string]any)["edit"] != false {
		t.Fatalf("listed message: %v", listed)
	}
	comment := find(f.kit.mustStatus(200, "GET", "/api/posts/"+pid+"/comments", nil), "comments", com["id"].(string))
	if comment == nil || comment["share"].(map[string]any)["message_id"] != msg["id"] || comment["can"].(map[string]any)["edit"] != false {
		t.Fatalf("listed comment: %v", comment)
	}
	f.kit.mustStatus(403, "PUT", "/api/messages/"+msg["id"].(string), map[string]string{"body_html": "<p>Edited</p>"})
	f.kit.mustStatus(403, "PUT", "/api/comments/"+com["id"].(string), map[string]string{"body_html": "<p>Edited</p>"})

	// Sharing again makes another message and comment. Ordinary messages and comments have no share.
	again, _ := f.share(f.kit, pid, room)
	if again["id"] == msg["id"] || again["group_id"] != room {
		t.Fatalf("second share: %v", again)
	}
	plain := f.kit.mustStatus(201, "POST", rootPath+"/messages", map[string]string{"body_html": "<p>Plain</p>"})
	if plain["share"] != nil {
		t.Fatalf("plain message has a share: %v", plain)
	}
	if n := f.kit.mustStatus(200, "GET", "/api/posts/"+pid, nil)["comment_count"]; n != float64(2) {
		t.Fatalf("comment count: %v", n)
	}

	// A reply to the shared message says that it quotes a share.
	reply := f.mo.mustStatus(201, "POST", rootPath+"/messages", map[string]any{"body_html": "<p>Nice</p>", "reply_to": msg["id"]})
	if reply["reply_to"].(map[string]any)["shared"] != true || plain["reply_to"] != nil {
		t.Fatalf("reply to a share: %v", reply)
	}
}

func TestSharingFollowsTheDestinationRules(t *testing.T) {
	f := newShareFixture(t)
	open := f.room(f.kit, "Open", "open", "both")
	other := f.room(f.kit, "Other", "open", "both")
	private := f.room(f.kit, "Private", "private", "both")
	quiet := f.room(f.kit, "Quiet", "private", "posts")
	dm := f.kit.mustStatus(201, "POST", "/api/groups", map[string]any{"kind": "dm", "members": []string{f.moID}})["id"].(string)

	home := f.post(f.kit, perm.Root, "Home post")
	openPost := f.post(f.kit, open, "Open post")
	privatePost := f.post(f.kit, private, "Private post")
	quietPost := f.post(f.kit, quiet, "Quiet post")

	before := len(ids(f.kit.mustStatus(200, "GET", rootPath+"/messages", nil), "messages"))
	for _, c := range []struct{ post, group string }{
		{home, open}, {openPost, other}, {openPost, dm}, {privatePost, perm.Root}, {quietPost, quiet},
	} {
		f.kit.mustStatus(403, "POST", "/api/posts/"+c.post+"/share", map[string]string{"group_id": c.group})
	}
	// Someone who cannot see the post cannot share it.
	f.mo.mustStatus(404, "POST", "/api/posts/"+privatePost+"/share", map[string]string{"group_id": private})
	// Turning Home's chat off removes it from the choices, and a share sent from an older menu is refused.
	f.owner.mustStatus(200, "PUT", rootPath, map[string]string{"mode": "posts"})
	if got := shareIn(f.kit.mustStatus(200, "GET", "/api/posts/"+openPost, nil)); !slices.Equal(got, []string{open}) {
		t.Fatalf("share_in with Home chat off: %v", got)
	}
	f.kit.mustStatus(403, "POST", "/api/posts/"+openPost+"/share", map[string]string{"group_id": perm.Root})
	// A refused share writes neither a message nor a comment.
	f.owner.mustStatus(200, "PUT", rootPath, map[string]string{"mode": "both"})
	if after := len(ids(f.kit.mustStatus(200, "GET", rootPath+"/messages", nil), "messages")); after != before {
		t.Fatalf("messages before %d, after %d", before, after)
	}
	for _, p := range []string{home, openPost, privatePost, quietPost} {
		if n := f.kit.mustStatus(200, "GET", "/api/posts/"+p, nil)["comment_count"]; n != float64(0) {
			t.Fatalf("comments on %s after refused shares: %v", p, n)
		}
	}
}

func TestSharingNotifiesAsAChatMessageAndFollowsThePost(t *testing.T) {
	f := newShareFixture(t)
	pid := f.post(f.mo, perm.Root, "Mo's post")
	f.share(f.kit, pid, perm.Root)
	kinds := func(c *client) []string {
		var out []string
		for _, n := range c.mustStatus(200, "GET", "/api/notifications", nil)["notifications"].([]any) {
			n := n.(map[string]any)
			out = append(out, fmt.Sprint(n["kind"], " ", n["post_id"] != nil))
		}
		return out
	}
	// Mo is notified of the message in Home's chat, and not of a comment on the post.
	if got := kinds(f.mo); !slices.Equal(got, []string{"message false"}) {
		t.Fatalf("mo's notifications: %v", got)
	}
	// Sharing makes kit follow the post, as commenting does, so a later comment notifies kit.
	if got := f.kit.mustStatus(200, "GET", "/api/posts/"+pid+"/notifications", nil)["following"]; got != true {
		t.Fatalf("kit following after sharing: %v", got)
	}
	f.mo.mustStatus(201, "POST", "/api/posts/"+pid+"/comments", map[string]string{"body_html": "<p>Thanks</p>"})
	if got := kinds(f.kit); len(got) != 1 || got[0] != "comment true" {
		t.Fatalf("kit's notifications: %v", got)
	}
	// Sharing again does not undo an explicit mute.
	f.kit.mustStatus(200, "PUT", "/api/posts/"+pid+"/notifications", map[string]bool{"following": false})
	f.share(f.kit, pid, perm.Root)
	if got := f.kit.mustStatus(200, "GET", "/api/posts/"+pid+"/notifications", nil)["following"]; got != false {
		t.Fatalf("kit following after muting and sharing again: %v", got)
	}
}

func TestDeletingASharedMessageDeletesItsComment(t *testing.T) {
	f := newShareFixture(t)
	pid := f.post(f.mo, perm.Root, "Mo's post")
	hello := f.mo.mustStatus(201, "POST", "/api/posts/"+pid+"/comments", map[string]string{"body_html": "<p>Hello</p>"})["id"].(string)
	comments := func() []string {
		return ids(f.kit.mustStatus(200, "GET", "/api/posts/"+pid+"/comments", nil), "comments")
	}
	messages := func() []string { return ids(f.kit.mustStatus(200, "GET", rootPath+"/messages", nil), "messages") }

	// The author deletes one share's message. Its comment goes, and the other comment and share stay.
	a, aComment := f.share(f.kit, pid, perm.Root)
	b, bComment := f.share(f.kit, pid, perm.Root)
	f.kit.mustStatus(200, "DELETE", "/api/messages/"+a["id"].(string), nil)
	if got := comments(); !slices.Equal(got, []string{bComment["id"].(string), hello}) {
		t.Fatalf("comments after deleting a shared message: %v (deleted %s)", got, aComment["id"])
	}
	// The comment can be deleted on its own. The message stays, and deleting it later still works.
	f.mo.mustStatus(200, "DELETE", "/api/comments/"+bComment["id"].(string), nil)
	if !slices.Contains(messages(), b["id"].(string)) {
		t.Fatal("deleting the comment deleted the message")
	}
	f.kit.mustStatus(200, "DELETE", "/api/messages/"+b["id"].(string), nil)

	// A report's Delete action.
	c, cComment := f.share(f.kit, pid, perm.Root)
	f.mo.mustStatus(204, "POST", "/api/reports", map[string]string{"kind": "message", "id": c["id"].(string), "reason": "Spam"})
	f.owner.mustStatus(204, "POST", "/api/reports/message/"+c["id"].(string)+"/delete", nil)
	if slices.Contains(comments(), cComment["id"].(string)) {
		t.Fatal("a report's Delete left the share's comment")
	}

	// The removal of the user who shared.
	jo, joID := f.registerAnother("jo")
	_, dComment := f.share(jo, pid, perm.Root)
	f.owner.mustStatus(204, "DELETE", "/api/users/"+joID, nil)
	if slices.Contains(comments(), dComment["id"].(string)) {
		t.Fatal("removing the user left the share's comment")
	}

	// The deletion of the room that holds the message, after the post moved out of it.
	room := f.room(f.kit, "Moving", "open", "both")
	moved := f.post(f.kit, room, "Moving post")
	_, eComment := f.share(f.kit, moved, room)
	f.kit.mustStatus(200, "PUT", "/api/posts/"+moved, map[string]string{"body_html": "<p>Moving post</p>", "group_id": perm.Root})
	f.kit.mustStatus(200, "DELETE", "/api/groups/"+room, nil)
	if got := ids(f.kit.mustStatus(200, "GET", "/api/posts/"+moved+"/comments", nil), "comments"); len(got) != 0 {
		t.Fatalf("comments on the moved post after deleting the room: %v (share comment %s)", got, eComment["id"])
	}
	deleted := false
	for _, e := range f.kit.readEvents(500) {
		if e["kind"] == "comment_delete" && e["payload"].(map[string]any)["id"] == eComment["id"] {
			deleted = true
		}
	}
	if !deleted {
		t.Fatal("no comment_delete event for the share's comment")
	}

	// Deleting the post keeps the message, which still names the post.
	g, _ := f.share(f.kit, pid, perm.Root)
	f.mo.mustStatus(200, "DELETE", "/api/posts/"+pid, nil)
	kept := find(f.kit.mustStatus(200, "GET", rootPath+"/messages", nil), "messages", g["id"].(string))
	if kept == nil || kept["share"].(map[string]any)["post_id"] != pid {
		t.Fatalf("message after deleting the post: %v", kept)
	}
	f.kit.mustStatus(404, "GET", "/api/posts/"+pid, nil)
}

func TestAReportOfASharedMessageSaysItSharesAPost(t *testing.T) {
	f := newShareFixture(t)
	pid := f.post(f.mo, perm.Root, "Mo's post")
	msg, com := f.share(f.kit, pid, perm.Root)
	plain := f.kit.mustStatus(201, "POST", rootPath+"/messages", map[string]string{"body_html": "<p>Plain</p>"})
	for _, item := range []struct{ kind, id string }{{"message", msg["id"].(string)}, {"comment", com["id"].(string)}, {"message", plain["id"].(string)}} {
		f.mo.mustStatus(204, "POST", "/api/reports", map[string]string{"kind": item.kind, "id": item.id, "reason": "Spam"})
	}
	shared := map[string]bool{}
	for _, r := range reportsOf(f.owner) {
		shared[r["id"].(string)] = r["shared"] == true
	}
	if !shared[msg["id"].(string)] || !shared[com["id"].(string)] || shared[plain["id"].(string)] {
		t.Fatalf("report shared flags: %v", shared)
	}
}
