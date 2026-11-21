package api

import (
	"encoding/base64"
	"errors"
	"net/http"
	"strconv"
	"strings"
)

type pageCursor struct {
	CreatedAt int64
	ID        string
}

// page trims the extra row and returns the last displayed item's position.
func page[T any](items []T, limit int, position func(T) pageCursor) ([]T, *string) {
	if len(items) <= limit {
		return items, nil
	}
	items = items[:limit]
	next := encodeCursor(position(items[limit-1]))
	return items, &next
}

// encodeCursor writes a position as the opaque cursor that clients send back.
func encodeCursor(c pageCursor) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strconv.FormatInt(c.CreatedAt, 10) + ":" + c.ID))
}

// pageParams reads the cursor for lists ordered by creation time and ID, newest first.
func pageParams(r *http.Request, defaultLimit, maxLimit int) (before pageCursor, limit int, err error) {
	limit = defaultLimit
	if v, e := strconv.Atoi(r.URL.Query().Get("limit")); e == nil && v > 0 && v <= maxLimit {
		limit = v
	}
	before.CreatedAt = 1 << 62
	raw := r.URL.Query().Get("before")
	if raw == "" {
		return before, limit, nil
	}
	before, err = decodeCursor(raw)
	return before, limit, err
}

// decodeCursor reads a cursor that encodeCursor wrote.
func decodeCursor(raw string) (pageCursor, error) {
	invalid := errors.New("Invalid page cursor")
	if len(raw) > 256 {
		return pageCursor{}, invalid
	}
	decoded, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return pageCursor{}, invalid
	}
	timestamp, id, found := strings.Cut(string(decoded), ":")
	createdAt, err := strconv.ParseInt(timestamp, 10, 64)
	if !found || err != nil || createdAt < 0 || id == "" {
		return pageCursor{}, invalid
	}
	return pageCursor{CreatedAt: createdAt, ID: id}, nil
}
