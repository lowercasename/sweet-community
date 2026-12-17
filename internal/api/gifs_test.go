package api

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/gif"
	"strings"
	"testing"

	"sweet/internal/db"
	"sweet/internal/images"
)

func animatedGIF(t *testing.T) []byte {
	t.Helper()
	frame := image.NewPaletted(image.Rect(0, 0, 40, 40), color.Palette{color.White, color.Black})
	var b bytes.Buffer
	if err := gif.EncodeAll(&b, &gif.GIF{Image: []*image.Paletted{frame, frame}, Delay: []int{10, 10}}); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func TestCommunityGIFs(t *testing.T) {
	ts, owner, s := newTestServerWith(t)
	kit, _ := registerMember(t, ts, owner, "kit")
	mo, _ := registerMember(t, ts, owner, "mo")
	newClient(t, ts).mustStatus(401, "GET", "/api/gifs", nil)
	_, img := kit.upload(animatedGIF(t))
	path := "/api/gifs/" + img["id"].(string)
	url := img["url"].(string)
	body := map[string]string{"name": " Slow clap ", "tags": "applause"}
	_, png := kit.upload(testPNG(40, 40))
	still := "/api/gifs/" + png["id"].(string)
	mo.mustStatus(404, "POST", still, body)
	kit.mustStatus(204, "POST", still, body)
	mo.mustStatus(200, "GET", png["url"].(string), nil)
	kit.mustStatus(204, "DELETE", still, nil)
	mo.mustStatus(404, "GET", png["url"].(string), nil)
	mo.mustStatus(404, "POST", path, body)
	mo.mustStatus(404, "GET", url, nil)
	mo.mustStatus(404, "DELETE", path, nil)
	owner.mustStatus(404, "DELETE", path, nil)
	for _, name := range []string{" ", strings.Repeat("z", 61)} {
		kit.mustStatus(422, "POST", path, map[string]string{"name": name})
	}
	kit.mustStatus(204, "POST", path, body)
	kit.mustStatus(409, "POST", path, body)
	mo.mustStatus(200, "GET", url, nil)
	mo.mustStatus(404, "POST", path, body)
	mo.mustStatus(403, "DELETE", path, nil)
	mo.mustStatus(204, "PUT", path+"/favourite", nil)
	list := func(c *client) []any { return c.mustStatus(200, "GET", "/api/gifs", nil)["gifs"].([]any) }
	item := list(mo)[0].(map[string]any)
	if item["favourite"] != true || item["name"] != "Slow clap" || item["tags"] != "applause" || item["can_remove"] != false || list(kit)[0].(map[string]any)["favourite"] != false {
		t.Fatal(item)
	}
	mo.mustStatus(204, "DELETE", path+"/favourite", nil)
	msg := mo.mustStatus(201, "POST", rootPath+"/messages", map[string]string{"body_html": imgTag(img)})
	mo.mustStatus(200, "DELETE", "/api/messages/"+msg["id"].(string), nil)
	sweep := func() {
		if _, err := images.Sweep(context.Background(), s.DB, s.Images, db.Now()+1); err != nil {
			t.Fatal(err)
		}
	}
	sweep()
	mo.mustStatus(200, "GET", url, nil)
	gid := mo.mustStatus(201, "POST", "/api/groups", map[string]string{"name": "Private"})["id"].(string)
	post := mo.mustStatus(201, "POST", "/api/groups/"+gid+"/posts", map[string]string{"body_html": imgTag(img)})
	owner.mustStatus(204, "DELETE", path, nil)
	if len(list(mo)) != 0 {
		t.Fatal("Removed GIF still listed")
	}
	mo.mustStatus(404, "PUT", path+"/favourite", nil)
	sweep()
	owner.mustStatus(404, "GET", url, nil)
	mo.mustStatus(200, "GET", url, nil)
	mo.mustStatus(200, "DELETE", "/api/posts/"+post["id"].(string), nil)
	sweep()
	kit.mustStatus(404, "GET", url, nil)
}

func TestRemovedUserLeavesNoGIFListingsOrFavourites(t *testing.T) {
	ts, owner, s := newTestServerWith(t)
	kit, uid := registerMember(t, ts, owner, "kit")
	for _, c := range []*client{kit, owner} {
		_, img := c.upload(animatedGIF(t))
		path := "/api/gifs/" + img["id"].(string)
		c.mustStatus(204, "POST", path, map[string]string{"name": "wave"})
		kit.mustStatus(204, "PUT", path+"/favourite", nil)
	}
	owner.mustStatus(204, "DELETE", "/api/users/"+uid, nil)
	var count int
	if err := s.DB.QueryRow("SELECT count(*) FROM gif_favourites").Scan(&count); err != nil || count != 0 {
		t.Fatalf("favourites left %d %v", count, err)
	}
	if len(owner.mustStatus(200, "GET", "/api/gifs", nil)["gifs"].([]any)) != 1 {
		t.Fatal("Only the owner's GIF should remain")
	}
}
