package push

import (
	"context"
	"fmt"
	"log"
	"strings"
	"testing"

	"sweet/internal/store"
)

type deliveryResult struct {
	gone bool
	err  error
}

func (r deliveryResult) Send(context.Context, Subscription, []byte) (bool, error) {
	return r.gone, r.err
}

func deliveryLog(t *testing.T, count int, result deliveryResult, allowed func(context.Context) (bool, error)) (string, []store.PushSubscription) {
	t.Helper()
	ctx := context.Background()
	d := deviceDB(t)
	for i := 0; i < count; i++ {
		sub := Subscription{Endpoint: fmt.Sprintf("https://web.push.apple.com/secret%d", i), Auth: "secret", P256dh: "private"}
		if _, err := Subscribe(ctx, d, "u", sub, int64(i), Enable); err != nil {
			t.Fatal(err)
		}
	}
	devices, err := store.New(d).ListPushSubscriptions(ctx, "u")
	if err != nil {
		t.Fatal(err)
	}
	var output strings.Builder
	previous := log.Writer()
	log.SetOutput(&output)
	defer log.SetOutput(previous)
	p := Pusher{DB: d, Send: result}
	err = p.Tell(ctx, "u", Payload{ID: "item", Revision: 3, Body: "private"}, allowed)
	if (err != nil) != (result.err != nil) {
		t.Fatalf("unexpected error: %v", err)
	}
	if strings.Contains(output.String(), "secret") || strings.Contains(output.String(), "private") {
		t.Fatal("private data logged")
	}
	return output.String(), devices
}

func TestDeliveryOutcome(t *testing.T) {
	for _, tc := range []struct {
		name   string
		result deliveryResult
		want   string
	}{
		{"success", deliveryResult{}, "accepted"},
		{"expired", deliveryResult{gone: true}, "gone"},
		{"rejection", deliveryResult{err: rejection(429)}, "rejected status=429"},
		{"network failure", deliveryResult{err: fmt.Errorf("secret URL")}, "failed error="},
	} {
		t.Run(tc.name, func(t *testing.T) {
			output, devices := deliveryLog(t, 1, tc.result, nil)
			prefix := "push: notification=item revision=3 user=u device=" + devices[0].ID + " provider=web.push.apple.com result="
			if !strings.Contains(output, prefix+"attempt") || !strings.Contains(output, prefix+tc.want) {
				t.Errorf("missing delivery outcome: %s", output)
			}
		})
	}
}

func TestNoSubscriptionLog(t *testing.T) {
	output, _ := deliveryLog(t, 0, deliveryResult{}, nil)
	if !strings.Contains(output, "result=suppressed reason=no_subscription") {
		t.Error(output)
	}
}

func TestEverySkippedDeviceIsLoggedWhenEligibilityChanges(t *testing.T) {
	checks := 0
	output, devices := deliveryLog(t, 3, deliveryResult{}, func(context.Context) (bool, error) { checks++; return checks == 1, nil })
	if strings.Count(output, "result=attempt") != 1 || strings.Count(output, "result=suppressed reason=ineligible") != 2 {
		t.Fatal(output)
	}
	for _, device := range devices {
		if !strings.Contains(output, "device="+device.ID+" ") {
			t.Fatalf("device missing: %s", output)
		}
	}
}
