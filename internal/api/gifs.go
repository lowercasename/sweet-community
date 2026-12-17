package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"sweet/internal/db"
	"sweet/internal/events"
	"sweet/internal/perm"
	"sweet/internal/store"
)

func (s *Server) listGIFs(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	me, _ := userFrom(ctx)
	q := s.q()
	a, err := actorIn(ctx, q, me, perm.Root)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	rows, err := q.ListGIFs(ctx, me.ID)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, wireGIFs(rows, a))
}

func (s *Server) changeGIF(w http.ResponseWriter, r *http.Request) {
	var in struct{ Name, Tags string }
	if r.Method == http.MethodPost {
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&in) != nil {
			writeErr(w, 400, "Check the image name and search terms.")
			return
		}
		in.Name = strings.TrimSpace(in.Name)
		in.Tags = strings.TrimSpace(in.Tags)
		if in.Name == "" || utf8.RuneCountInString(in.Name) > 60 || utf8.RuneCountInString(in.Tags) > 200 {
			writeErr(w, 422, "Enter a name of up to 60 characters. Search terms can total up to 200 characters.")
			return
		}
	}
	ctx := r.Context()
	me, _ := userFrom(ctx)
	id := r.PathValue("id")
	now := db.Now()
	s.loggedMany(w, r, now, func(q *store.Queries) ([]events.Entry, any, int, error) {
		a, err := actorIn(ctx, q, me, perm.Root)
		if err != nil {
			return nil, nil, 500, err
		}
		lookup := q.GetImage
		if r.Method == http.MethodDelete {
			lookup = q.GetListedGIF
		}
		img, err := lookup(ctx, id)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil, 404, errNotFound
		}
		if err != nil {
			return nil, nil, 500, err
		}
		if r.Method == http.MethodPost {
			if !perm.ShareGIF(a, img.UploaderID) {
				return nil, nil, 404, errNotFound
			}
			n, err := q.AddGIF(ctx, store.AddGIFParams{ImageID: id, Name: in.Name, Tags: in.Tags, CreatedAt: now})
			if err != nil {
				return nil, nil, 500, err
			}
			if n == 0 {
				return nil, nil, 409, errors.New("This image is already in the community library.")
			}
		} else {
			if !perm.RemoveGIF(a, img.UploaderID) {
				return nil, nil, 403, errors.New("Only the uploader and community staff can remove this image from the community library.")
			}
			if err := q.RemoveGIF(ctx, id); err != nil {
				return nil, nil, 500, err
			}
		}
		return nil, nil, 204, nil
	})
}

func (s *Server) favouriteGIF(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	me, _ := userFrom(ctx)
	id := r.PathValue("id")
	s.loggedMany(w, r, db.Now(), func(q *store.Queries) ([]events.Entry, any, int, error) {
		if r.Method == http.MethodPut {
			n, err := q.FavouriteGIF(ctx, store.FavouriteGIFParams{UserID: me.ID, ImageID: id})
			if err != nil {
				return nil, nil, 500, err
			}
			if n == 0 {
				return nil, nil, 404, errNotFound
			}
		} else if err := q.UnfavouriteGIF(ctx, store.UnfavouriteGIFParams{UserID: me.ID, ImageID: id}); err != nil {
			return nil, nil, 500, err
		}
		return nil, nil, 204, nil
	})
}
