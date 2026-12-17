// Package push sends web push notifications.
// For a mention or a comment on the user's post, it sends a short message to
// each device the user has subscribed. The browser's subscription is stored
// as the browser describes it. A subscription the push service reports as
// gone is excluded from delivery.
package push

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/google/uuid"

	"sweet/internal/db"
	"sweet/internal/store"
)

// Subscription is one device's push subscription, as the browser's PushManager describes it.
type Subscription struct {
	Endpoint string `json:"endpoint"`
	P256dh   string `json:"p256dh"`
	Auth     string `json:"auth"`
}

// Payload is the content the service worker shows. It has a title, a body line, and the URL opened on tap.
type Payload struct {
	ID       string `json:"id"`
	Revision int64  `json:"revision"`
	Scope    string `json:"scope"`
	At       int64  `json:"at"`
	Title    string `json:"title"`
	Body     string `json:"body"`
	URL      string `json:"url"`
	// Tag groups pushes on a device. A new push with the same tag replaces the
	// one currently shown, so a conversation produces one notification rather
	// than several.
	Tag string `json:"tag,omitempty"`
}

// Sender delivers one payload to one device. gone is true when the push
// service reports that the subscription no longer exists. The caller then
// marks the subscription as expired.
type Sender interface {
	Send(ctx context.Context, sub Subscription, data []byte) (gone bool, err error)
}

// Keys is the instance's VAPID key pair. It is generated once and stored in settings.
type Keys struct {
	Public, Private string
}

const (
	keyPublic  = "vapid_public"
	keyPrivate = "vapid_private"
)

// LoadKeys reads the instance's keys. On first use it generates and stores them.
func LoadKeys(ctx context.Context, d *sql.DB) (Keys, error) {
	q := store.New(d)
	pub, err1 := q.GetSetting(ctx, keyPublic)
	priv, err2 := q.GetSetting(ctx, keyPrivate)
	if err1 == nil && err2 == nil && pub != "" && priv != "" {
		return Keys{Public: pub, Private: priv}, nil
	}
	if (err1 != nil && !errors.Is(err1, sql.ErrNoRows)) || (err2 != nil && !errors.Is(err2, sql.ErrNoRows)) {
		return Keys{}, errors.Join(err1, err2)
	}
	priv, pub, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		return Keys{}, err
	}
	if err := q.SetSetting(ctx, store.SetSettingParams{Key: keyPublic, Value: pub}); err != nil {
		return Keys{}, err
	}
	if err := q.SetSetting(ctx, store.SetSettingParams{Key: keyPrivate, Value: priv}); err != nil {
		return Keys{}, err
	}
	return Keys{Public: pub, Private: priv}, nil
}

// WebPush is the production Sender. It uses the Web Push protocol with VAPID
// through the browser vendors' push services.
type WebPush struct {
	Keys Keys
	// Subscriber is the contact for this sender, either a mailto: URL or the instance's address.
	Subscriber string
}

type rejection int

func (r rejection) Error() string { return fmt.Sprintf("push service answered %d", r) }

func (w WebPush) Send(ctx context.Context, sub Subscription, data []byte) (bool, error) {
	res, err := webpush.SendNotificationWithContext(ctx, data, &webpush.Subscription{
		Endpoint: sub.Endpoint,
		Keys:     webpush.Keys{P256dh: sub.P256dh, Auth: sub.Auth},
	}, &webpush.Options{
		// Firefox on Android rejects the library's default 4096-byte padded payload.
		RecordSize:      2048,
		Subscriber:      w.Subscriber,
		VAPIDPublicKey:  w.Keys.Public,
		VAPIDPrivateKey: w.Keys.Private,
		TTL:             int((24 * time.Hour).Seconds()),
		Urgency:         webpush.UrgencyNormal,
		HTTPClient:      noRedirects,
	})
	if err != nil {
		return false, err
	}
	defer res.Body.Close()
	io.Copy(io.Discard, res.Body)
	switch {
	case res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusGone:
		return true, nil
	case res.StatusCode < 200 || res.StatusCode >= 300:
		return false, rejection(res.StatusCode)
	}
	return false, nil
}

// Pusher sends a payload to a user's devices. It is safe to call from a
// goroutine after the transaction that created the notification has committed.
type Pusher struct {
	DB   *sql.DB
	Send Sender
	// Timeout is the limit for each delivery. Zero means ten seconds.
	Timeout time.Duration
}

// LogPrefix identifies an alert without including its content.
func LogPrefix(id string, revision int64, userID string) string {
	return fmt.Sprintf("push: notification=%s revision=%d user=%s", id, revision, userID)
}

// Tell checks eligibility before each delivery and records the outcome for each device.
func (p *Pusher) Tell(ctx context.Context, userID string, payload Payload, allowed func(context.Context) (bool, error)) error {
	q := store.New(p.DB)
	subs, err := q.ListPushSubscriptions(ctx, userID)
	if err != nil {
		return err
	}
	prefix := LogPrefix(payload.ID, payload.Revision, userID)
	if len(subs) == 0 {
		log.Printf("%s result=suppressed reason=no_subscription", prefix)
		return nil
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	timeout := p.Timeout
	if timeout == 0 {
		timeout = 10 * time.Second
	}
	var errs []error
	ineligible := false
	for _, candidate := range subs {
		host := "unknown"
		if u, err := url.Parse(candidate.Endpoint); err == nil {
			host = u.Hostname()
		}
		device := fmt.Sprintf("%s device=%s provider=%s", prefix, candidate.ID, host)
		s, err := q.GetCurrentPushSubscription(ctx, store.GetCurrentPushSubscriptionParams{ID: candidate.ID, UserID: userID})
		if errors.Is(err, sql.ErrNoRows) {
			log.Printf("%s result=suppressed reason=subscription_changed", device)
			continue
		}
		if err != nil {
			return err
		}
		if allowed != nil && !ineligible {
			ok, err := allowed(ctx)
			if err != nil {
				return err
			}
			ineligible = !ok
		}
		if ineligible {
			log.Printf("%s result=suppressed reason=ineligible", device)
			continue
		}
		log.Printf("%s result=attempt", device)
		sctx, cancel := context.WithTimeout(ctx, timeout)
		gone, err := p.Send.Send(sctx, Subscription{Endpoint: s.Endpoint, P256dh: s.P256dh, Auth: s.Auth}, data)
		cancel()
		if gone {
			log.Printf("%s result=gone", device)
			if err := q.ExpirePushSubscription(ctx, store.ExpirePushSubscriptionParams{ExpiredAt: db.Now(), ID: s.ID, UserID: userID, P256dh: s.P256dh, Auth: s.Auth}); err != nil {
				errs = append(errs, err)
			}
			continue
		}
		// Transport errors can contain the full subscription URL.
		if err == nil {
			log.Printf("%s result=accepted", device)
		} else {
			var status rejection
			if errors.As(err, &status) {
				log.Printf("%s result=rejected status=%d", device, int(status))
			} else {
				log.Printf("%s result=failed error=%T", device, err)
			}
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// MaxSubscriptions is how many devices one user can subscribe. Subscribing
// another device deletes the oldest subscription.
const MaxSubscriptions = 10

var ErrUnverified = errors.New("subscription needs confirmation")

type RegistrationMode string

const (
	Check   RegistrationMode = "check"
	Restore RegistrationMode = "restore"
	Enable  RegistrationMode = "enable"
)

// Subscribe returns whether the registration changed. Only an explicit opt-in may switch accounts.
func Subscribe(ctx context.Context, d *sql.DB, userID string, sub Subscription, now int64, mode RegistrationMode) (bool, error) {
	q := store.New(d)
	if mode != Enable {
		rows, err := q.ListPushSubscriptions(ctx, userID)
		if err != nil {
			return false, err
		}
		for _, row := range rows {
			if row.Endpoint == sub.Endpoint && row.P256dh == sub.P256dh && row.Auth == sub.Auth {
				return false, nil
			}
		}
		if mode == Check {
			return false, ErrUnverified
		}
	}
	id, err := uuid.NewV7()
	if err != nil {
		return false, err
	}
	params := store.CreatePushSubscriptionParams{
		ID: id.String(), UserID: userID, Endpoint: sub.Endpoint,
		P256dh: sub.P256dh, Auth: sub.Auth, CreatedAt: now, DeviceLimit: MaxSubscriptions,
	}
	if mode != Enable {
		params.RecoverOnly = 1
	}
	changed, err := q.CreatePushSubscription(ctx, params)
	if err != nil {
		return false, err
	}
	if changed == 0 {
		return false, ErrUnverified
	}
	return true, q.TrimPushSubscriptions(ctx, store.TrimPushSubscriptionsParams{UserID: userID, Keep: MaxSubscriptions})
}

// pushHosts are the push services of the browsers Sweet supports: Chrome and the other Chromium browsers, Firefox,
// Safari, and Edge on Windows, whose hosts end in notify.windows.com.
var pushHosts = map[string]bool{
	"fcm.googleapis.com":                true,
	"android.googleapis.com":            true,
	"updates.push.services.mozilla.com": true,
	"web.push.apple.com":                true,
}

// AllowedEndpoint reports whether a subscription's endpoint is an https address on a browser's push service, on the
// default port. The server sends a request to every stored endpoint, so any other address would let a user make the
// server send requests to hosts of their choice.
func AllowedEndpoint(endpoint string) bool {
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	return pushHosts[host] || strings.HasSuffix(host, ".notify.windows.com")
}

// noRedirects is the HTTP client for push deliveries. A push service answers directly and never redirects, so a
// redirect is refused rather than followed to another host.
var noRedirects = &http.Client{
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// Unsubscribe deletes one device subscription of a user.
func Unsubscribe(ctx context.Context, d *sql.DB, userID, endpoint string) error {
	return store.New(d).DeletePushSubscription(ctx, store.DeletePushSubscriptionParams{Endpoint: endpoint, UserID: userID})
}
