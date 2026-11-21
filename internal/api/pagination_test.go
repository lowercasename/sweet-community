package api

import (
	"encoding/base64"
	"fmt"
	"net/url"
	"slices"
	"testing"

	"sweet/internal/perm"
)

func TestPaginationRejectsInvalidCursors(t *testing.T) {
	_, owner := newTestServer(t)
	for _, raw := range []string{"100", "bad:cursor", "-1:item", "100:", "100" + string(make([]byte, 300))} {
		for _, value := range []string{raw, base64.RawURLEncoding.EncodeToString([]byte(raw))} {
			owner.mustStatus(400, "GET", rootPath+"/posts?before="+url.QueryEscape(value), nil)
		}
	}
}

func TestPaginationContinuesAfterCursorItemIsDeleted(t *testing.T) {
	_, owner, srv := newTestServerWith(t)
	var ids []string
	for i := 0; i < 3; i++ {
		p := owner.mustStatus(201, "POST", rootPath+"/posts", map[string]string{"body_html": "<p>Post</p>"})
		ids = append(ids, p["id"].(string))
	}
	if _, err := srv.DB.Exec(`UPDATE posts SET created_at = 100`); err != nil {
		t.Fatal(err)
	}
	first := owner.mustStatus(200, "GET", rootPath+"/posts?limit=2", nil)
	owner.mustStatus(200, "DELETE", "/api/posts/"+ids[1], nil)
	second := owner.mustStatus(200, "GET", rootPath+"/posts?limit=2&before="+url.QueryEscape(fmt.Sprint(first["next_before"])), nil)
	posts := second["posts"].([]any)
	if len(posts) != 1 || posts[0].(map[string]any)["id"] != ids[0] || second["next_before"] != nil {
		t.Fatalf("page after deleting the cursor item: %v", second)
	}
}

func TestPaginationIncludesEveryItemWithEqualTimestamps(t *testing.T) {
	_, owner, srv := newTestServerWith(t)
	uid := owner.mustStatus(200, "GET", "/api/me", nil)["id"].(string)
	for i := 1; i <= 7; i++ {
		id := fmt.Sprintf("item%02d", i)
		created := 100
		if i >= 6 {
			created = 200
		}
		for _, query := range []string{
			`INSERT INTO posts (id, group_id, author_id, body_html, body_text, created_at) VALUES (?, '00000000-0000-7000-8000-000000000000', ?, '', '', ?)`,
			`INSERT INTO comments (id, post_id, author_id, body_html, body_text, created_at) VALUES (?, 'item01', ?, '', '', ?)`,
			`INSERT INTO messages (id, group_id, author_id, body_html, body_text, created_at) VALUES (?, '00000000-0000-7000-8000-000000000000', ?, '', '', ?)`,
			`INSERT INTO notifications (id, user_id, actor_id, kind, group_id, created_at) VALUES (?, ?2, ?2, 'added', '00000000-0000-7000-8000-000000000000', ?)`,
		} {
			if _, err := srv.DB.Exec(query, id, uid, created); err != nil {
				t.Fatal(err)
			}
		}
	}
	for _, list := range []struct{ path, key string }{
		{rootPath + "/posts", "posts"},
		{"/api/users/raphael/posts", "posts"},
		{"/api/posts/item01/comments", "comments"},
		{rootPath + "/messages", "messages"},
		{"/api/notifications", "notifications"},
	} {
		for _, limit := range []int{2, 3} {
			t.Run(fmt.Sprintf("%s/limit%d", list.path, limit), func(t *testing.T) {
				var got []string
				before := ""
				for pages := 0; pages < 8; pages++ {
					path := fmt.Sprintf("%s?limit=%d", list.path, limit)
					if before != "" {
						path += "&before=" + url.QueryEscape(before)
					}
					page := owner.mustStatus(200, "GET", path, nil)
					for _, item := range page[list.key].([]any) {
						got = append(got, item.(map[string]any)["id"].(string))
					}
					if page["next_before"] == nil {
						break
					}
					before = fmt.Sprint(page["next_before"])
				}
				want := []string{"item07", "item06", "item05", "item04", "item03", "item02", "item01"}
				if !slices.Equal(got, want) {
					t.Fatalf("paged IDs: %v, want %v", got, want)
				}
			})
		}
	}
}

// messageIDs lists the IDs on a message page, newest first.
func messageIDs(page map[string]any) []string {
	var ids []string
	for _, m := range page["messages"].([]any) {
		ids = append(ids, m.(map[string]any)["id"].(string))
	}
	return ids
}

func TestMessagesAroundAMessageReachEveryMessageInBothDirections(t *testing.T) {
	_, owner, srv := newTestServerWith(t)
	uid := owner.mustStatus(200, "GET", "/api/me", nil)["id"].(string)
	// Equal timestamps make the position of a message depend on its ID too.
	created := []int{100, 100, 100, 200, 300, 300, 400, 500, 500}
	var all []string
	for i, at := range created {
		id := fmt.Sprintf("item%02d", i+1)
		all = append([]string{id}, all...)
		if _, err := srv.DB.Exec(`INSERT INTO messages (id, group_id, author_id, body_html, body_text, created_at) VALUES (?, ?, ?, '', '', ?)`, id, perm.Root, uid, at); err != nil {
			t.Fatal(err)
		}
	}
	for _, limit := range []int{1, 4} {
		for _, target := range all {
			t.Run(fmt.Sprintf("%s/limit%d", target, limit), func(t *testing.T) {
				q := fmt.Sprintf("%s/messages?limit=%d", rootPath, limit)
				page := owner.mustStatus(200, "GET", q+"&around="+target, nil)
				got := messageIDs(page)
				if !slices.Contains(got, target) || len(got) > max(limit, 2) {
					t.Fatalf("page around %s: %v", target, got)
				}
				// Newer pages start at their cursor's message, so a message can appear on two pages.
				seen := map[string]bool{}
				for _, id := range got {
					seen[id] = true
				}
				for cursor := page["next_after"]; cursor != nil; {
					newer := owner.mustStatus(200, "GET", q+"&from="+url.QueryEscape(fmt.Sprint(cursor)), nil)
					for _, id := range messageIDs(newer) {
						seen[id] = true
					}
					if newer["next_before"] == nil {
						t.Fatalf("a newer page has no cursor to older messages: %v", newer)
					}
					cursor = newer["next_after"]
				}
				for cursor := page["next_before"]; cursor != nil; {
					older := owner.mustStatus(200, "GET", q+"&before="+url.QueryEscape(fmt.Sprint(cursor)), nil)
					for _, id := range messageIDs(older) {
						seen[id] = true
					}
					cursor = older["next_before"]
				}
				if len(seen) != len(all) {
					t.Fatalf("reached %d of %d messages from %s: %v", len(seen), len(all), target, seen)
				}
			})
		}
	}
	// The newest page has no newer messages.
	if newest := owner.mustStatus(200, "GET", rootPath+"/messages?limit=4", nil); newest["next_after"] != nil {
		t.Fatalf("newest page has a newer cursor: %v", newest)
	}
}

func TestMessagesAroundAMessageOutsideTheChatAreNotFound(t *testing.T) {
	_, owner := newTestServer(t)
	room := owner.mustStatus(201, "POST", "/api/groups", map[string]any{"name": "Elsewhere", "mode": "both"})
	other := owner.mustStatus(201, "POST", "/api/groups/"+room["id"].(string)+"/messages", map[string]string{"body_html": "<p>Elsewhere</p>"})
	gone := owner.mustStatus(201, "POST", rootPath+"/messages", map[string]string{"body_html": "<p>Gone</p>"})
	owner.mustStatus(200, "DELETE", "/api/messages/"+gone["id"].(string), nil)
	for _, id := range []string{other["id"].(string), gone["id"].(string), "missing"} {
		owner.mustStatus(404, "GET", rootPath+"/messages?around="+id, nil)
	}
}

func TestMessagesTakeOneCursorAtATime(t *testing.T) {
	_, owner := newTestServer(t)
	var ids []string
	for i := 0; i < 3; i++ {
		ids = append(ids, owner.mustStatus(201, "POST", rootPath+"/messages", map[string]string{"body_html": "<p>Hello</p>"})["id"].(string))
	}
	cursor := url.QueryEscape(fmt.Sprint(owner.mustStatus(200, "GET", rootPath+"/messages?limit=1", nil)["next_before"]))
	owner.mustStatus(200, "GET", rootPath+"/messages?from="+cursor, nil)
	owner.mustStatus(400, "GET", rootPath+"/messages?around="+ids[0]+"&before="+cursor, nil)
	owner.mustStatus(400, "GET", rootPath+"/messages?from="+cursor+"&before="+cursor, nil)
	owner.mustStatus(400, "GET", rootPath+"/messages?from=bad", nil)
}
