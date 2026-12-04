package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func parentTemplate() M {
	return M{"id": "parent", "name": "parent_follow_center", "status": "APPROVED", "language": "ar", "category": "UTILITY", "components": []any{M{"type": "HEADER", "format": "TEXT", "text": "مساء الخير يا ولي أمر {{1}}"}, M{"type": "BODY", "text": "الطالب {{1}} حضر {{2}} في {{3}} بسنتر {{4}} الساعة {{5}} جاب {{6}} من {{7}} و{{8}} الواجب"}}}
}
func centerCloudBatch(t *testing.T) (*whatsappCloud, M) {
	t.Helper()
	c, _ := reportCloudFixture(t)
	template := parentTemplate()
	_, err := c.app.db.sql.Exec(`UPDATE app_settings SET value=? WHERE key='whatsapp_cloud_templates'`, encode(M{"templates": []any{template}, "syncedAt": now(), "phoneNumberId": "123456", "businessAccountId": "654321"}))
	if err != nil {
		t.Fatal(err)
	}
	records := []any{}
	for i, maximum := range []float64{10, 12} {
		records = append(records, M{"id": []string{"paper", "online"}[i], "studentId": []string{"student-paper", "student-online"}[i], "name": "طالب تجريبي", "code": []string{"001", "002"}[i], "phone": "01012345678", "guardianPhone": "01112345678", "lesson": "الأولى", "month": "الثاني", "center": "سنتر تجريبي", "time": "18:00", "homework": "عمل", "attendance": "حاضر", "score": float64(8), "maximum": maximum})
	}
	result, err := c.saveCenterBatch(M{"title": "تقرير الامتحان", "records": records})
	if err != nil {
		t.Fatal(err)
	}
	fields, reason := templateBindings(template)
	if reason != "" {
		t.Fatal(reason)
	}
	mappings := []any{}
	for _, field := range fields {
		mappings = append(mappings, M{"source": field["suggestedSource"]})
	}
	return c, M{"centerBatchId": result["batchId"], "templateId": "parent", "mappings": mappings, "recipientKind": "guardian"}
}

// Simulate the signed-in desktop confirming the fixture's active students.
func answerActiveCenterRecipients(t *testing.T, c *whatsappCloud) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				for _, check := range c.app.absenceChecks.list() {
					if err := c.app.absenceChecks.resolve(M{"hostId": "test-host", "decisions": M{str(check["requestId"]): true}}); err != nil {
						t.Error(err)
						return
					}
				}
			}
		}
	}()
	t.Cleanup(func() { cancel(); <-done })
}

func TestCenterWhatsAppUsesEachRecordedMaximumAndSeparateHeaderVariables(t *testing.T) {
	c, base := centerCloudBatch(t)
	answerActiveCenterRecipients(t, c)
	preview, err := c.preview(M{"centerBatchId": base["centerBatchId"], "templateId": base["templateId"], "mappings": base["mappings"], "recipientKind": "guardian", "attemptIds": []any{"paper", "online"}})
	if err != nil {
		t.Fatal(err)
	}
	items := preview["items"].([]M)
	if items[0]["parameters"].([]string)[7] != "10" || items[1]["parameters"].([]string)[7] != "12" {
		t.Fatal("mixed maxima were lost", preview)
	}
	var sent atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/messages") {
			t.Error("text template must not render/upload PDF")
		}
		var payload M
		if json.NewDecoder(r.Body).Decode(&payload) != nil {
			t.Error("invalid payload")
		}
		if payload["to"] != "201112345678" {
			t.Error("guardian recipient was not selected")
		}
		components := payload["template"].(map[string]any)["components"].([]any)
		header := components[0].(map[string]any)
		body := components[1].(map[string]any)
		if header["type"] != "header" || len(header["parameters"].([]any)) != 1 || body["type"] != "body" || len(body["parameters"].([]any)) != 8 {
			t.Error("component-local parameter scopes lost")
		}
		sent.Add(1)
		json.NewEncoder(w).Encode(M{"messages": []M{{"id": "accepted"}}})
	}))
	defer provider.Close()
	c.baseURL = provider.URL
	c.client = provider.Client()
	request := M{}
	for key, value := range base {
		request[key] = value
	}
	request["attemptId"] = "paper"
	request["fingerprint"] = items[0]["fingerprint"]
	for range 2 {
		reply, err := c.sendReport(context.Background(), request)
		if err != nil || reply["record"].(M)["state"] != "accepted" {
			t.Fatal(reply, err)
		}
	}
	if sent.Load() != 1 {
		t.Fatal("duplicate center message")
	}
	var attempts int
	c.app.db.sql.QueryRow(`SELECT COUNT(*) FROM attempts`).Scan(&attempts)
	if attempts != 1 {
		t.Fatal("center snapshot became an exam attempt")
	}
}
func TestWhatsAppRateLimitRetriesRejectedMessagesWithoutRepeatingAcceptedOnes(t *testing.T) {
	c, base := centerCloudBatch(t)
	answerActiveCenterRecipients(t, c)
	c.batchGap = time.Millisecond
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 1 {
			w.WriteHeader(http.StatusTooManyRequests)
			json.NewEncoder(w).Encode(M{"error": M{"code": 130429}})
			return
		}
		json.NewEncoder(w).Encode(M{"messages": []M{{"id": "accepted"}}})
	}))
	defer provider.Close()
	c.baseURL = provider.URL
	c.client = provider.Client()
	prepared, err := c.prepare(M{"centerBatchId": base["centerBatchId"], "templateId": base["templateId"], "mappings": base["mappings"], "attemptId": "paper", "recipientKind": "guardian"})
	if err != nil {
		t.Fatal(err)
	}
	base["items"] = []any{M{"attemptId": "paper", "fingerprint": prepared.fingerprint}}
	if _, err = c.enqueueReports(context.Background(), base); err != nil {
		t.Fatal(err)
	}
	waitReportQueue(t, c)
	if calls.Load() != 2 {
		t.Fatal("rate limit should retry the definitively rejected request", calls.Load())
	}
	jobs, err := c.jobs()
	if err != nil || jobs["items"].([]M)[0]["accepted"] != 1 {
		t.Fatal(jobs, err)
	}
}

func TestWhatsAppRetiredImportedVersionIsRejectedBeforeSavingOrContactingMeta(t *testing.T) {
	c, _ := reportCloudFixture(t)
	var requests atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		t.Error("retired API version reached Meta")
	}))
	defer provider.Close()
	c.baseURL = provider.URL
	c.client = provider.Client()
	_, err := c.saveConfig(M{"phoneNumberId": "123456", "businessAccountId": "654321", "apiVersion": "v20.0"})
	if err == nil || !strings.Contains(safeSendError(err), "v20.0") {
		t.Fatal("retired imported version needs a clear correction", err)
	}
	config, err := c.config()
	if err != nil || config.APIVersion != "v23.0" {
		t.Fatal("invalid import overwrote working account", err)
	}
	config.APIVersion = "v20.0"
	_, err = c.metaRequest(context.Background(), config, metaCall{method: "GET", path: "654321/message_templates"})
	if err == nil || requests.Load() != 0 {
		t.Fatal("stored retired configuration must require an explicit upgrade", err)
	}
}

func TestQueuedCenterChecksEachStudentAgainOnRetry(t *testing.T) {
	for _, kind := range []string{"attendance", "grade"} {
		t.Run(kind, func(t *testing.T) { testQueuedCenterRecipients(t, kind) })
	}
}

func testQueuedCenterRecipients(t *testing.T, kind string) {
	c, _ := reportCloudFixture(t)
	c.batchGap = time.Millisecond
	tmpl := M{"id": "abs", "name": "absence", "status": "APPROVED", "language": "ar", "category": "UTILITY", "components": []any{M{"type": "BODY", "text": "متابعة الحصة"}}}
	_, err := c.app.db.sql.Exec("UPDATE app_settings SET value=? WHERE key='whatsapp_cloud_templates'", encode(M{"templates": []M{tmpl}, "syncedAt": now(), "phoneNumberId": "123456", "businessAccountId": "654321"}))
	if err != nil {
		t.Fatal(err)
	}
	ids := []any{"active", "suspended", "suspended-on-retry"}
	records := []any{}
	for i, id := range ids {
		attendance := "حاضر"
		if kind == "attendance" {
			attendance = "غائب"
			if id == "suspended" {
				attendance = "لم يُسجل حضور"
			}
		}
		records = append(records, M{"id": id, "studentId": id, "code": id, "name": id, "phone": "01000000000", "guardianPhone": []string{"01100000001", "01100000002", "01100000003"}[i], "attendance": attendance})
	}
	batch, err := c.saveCenterBatch(M{"title": "old lesson", "messageKind": kind, "records": records}) // existing batches may lack hostId
	if err != nil {
		t.Fatal(err)
	}
	req := M{"templateId": "abs", "mappings": []any{}, "centerBatchId": batch["batchId"], "attemptIds": ids, "recipientKind": "guardian"}
	preview, err := c.preview(req)
	if err != nil {
		t.Fatal(err)
	}
	items := []any{}
	for _, row := range preview["items"].([]M) {
		items = append(items, M{"attemptId": row["attemptId"], "fingerprint": row["fingerprint"]})
	}
	req["items"] = items
	var accepted, limited atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var data M
		if err := json.NewDecoder(r.Body).Decode(&data); err != nil {
			t.Error(err)
			return
		}
		switch data["to"] {
		case "201100000001":
			accepted.Add(1)
			json.NewEncoder(w).Encode(M{"messages": []M{{"id": "accepted"}}})
		case "201100000003":
			limited.Add(1)
			w.WriteHeader(http.StatusTooManyRequests)
			json.NewEncoder(w).Encode(M{"error": M{"code": 130429}})
		default:
			t.Error("excluded recipient reached provider")
		}
	}))
	defer provider.Close()
	c.baseURL = provider.URL
	c.client = provider.Client()
	if _, err = c.enqueueReports(context.Background(), req); err != nil {
		t.Fatal(err)
	}
	decided := map[string]int{}
	deadline := time.Now().Add(8 * time.Second)
	for decided["active"]+decided["suspended"]+decided["suspended-on-retry"] < 4 {
		if time.Now().After(deadline) {
			t.Fatal("missing send-time check", decided)
		}
		for _, check := range c.app.absenceChecks.list() {
			id := str(check["studentId"])
			decided[id]++
			active := id == "active" || (id == "suspended-on-retry" && decided[id] == 1)
			if err := c.app.absenceChecks.resolve(M{"hostId": "test-host", "decisions": M{str(check["requestId"]): active}}); err != nil {
				t.Fatal(err)
			}
		}
		time.Sleep(time.Millisecond)
	}
	waitReportQueue(t, c)
	jobs, err := c.jobs()
	if err != nil {
		t.Fatal(err)
	}
	job := jobs["items"].([]M)[0]
	if job["processed"] != 3 || job["accepted"] != 1 || job["failed"] != 0 || job["state"] != "completed" || accepted.Load() != 1 || limited.Load() != 1 {
		t.Fatal(job, accepted.Load(), limited.Load())
	}
}

func TestAbsenceDecisionCannotOutliveItsRequestOrComeFromAnotherHost(t *testing.T) {
	var checks centerAbsenceChecks
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { _, err := checks.check(ctx, "student", "original"); done <- err }()
	deadline := time.Now().Add(time.Second)
	for len(checks.list()) == 0 {
		if time.Now().After(deadline) {
			t.Fatal("no pending check")
		}
		time.Sleep(time.Millisecond)
	}
	requestID := str(checks.list()[0]["requestId"])
	if err := checks.resolve(M{"hostId": "other", "decisions": M{requestID: true}}); err != nil {
		t.Fatal(err)
	}
	if len(checks.list()) != 1 {
		t.Fatal("foreign decision consumed the request")
	}
	cancel()
	if err := <-done; err != context.Canceled {
		t.Fatalf("cancelled dispatch: %v", err)
	}
	if err := checks.resolve(M{"hostId": "original", "decisions": M{requestID: true}}); err != nil {
		t.Fatal(err)
	}
	if len(checks.list()) != 0 {
		t.Fatal("stale decision restored a cancelled dispatch")
	}
}
