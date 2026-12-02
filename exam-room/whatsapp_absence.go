package main

import (
	"context"
	"sync"
	"time"
)

// Only the authenticated desktop controller answers. Each decision is bound
// to one waiting send and is never cached in a batch or across retries.
type centerAbsenceCheck struct {
	studentID, hostID string
	result            chan bool
}

type centerAbsenceChecks struct {
	mu      sync.Mutex
	pending map[string]centerAbsenceCheck
}

func requiresAbsenceCheck(report *preparedWhatsAppReport, body M) bool {
	fields, ok := report.report["centerFields"].(M)
	if !ok || (fields["attendance"] != "غائب" && fields["attendance"] != "لم يُسجل حضور") {
		return false
	}
	kind := str(report.report["centerMessageKind"])
	if kind == "" || kind == "attendance" || kind == "followup" {
		return true
	}
	parts, _ := templateComponents(report.template)
	if fixedAbsencePhrase.MatchString(str(parts["BODY"]["text"])) {
		return true
	}
	mappings, _ := body["mappings"].([]any)
	for _, raw := range mappings {
		mapping, _ := raw.(M)
		if mapping["source"] == "attendance" {
			return true
		}
	}
	return false
}

func (c *centerAbsenceChecks) check(ctx context.Context, studentID, hostID string) (bool, error) {
	if studentID == "" {
		return false, fail("تعذر التحقق من هوية الطالب؛ افتح تقرير الغياب مجددًا.", 409)
	}
	id := token()
	check := centerAbsenceCheck{studentID, hostID, make(chan bool, 1)}
	c.mu.Lock()
	if c.pending == nil {
		c.pending = make(map[string]centerAbsenceCheck)
	}
	c.pending[id] = check
	c.mu.Unlock()
	defer func() {
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
	}()
	select {
	case active := <-check.result:
		return active, nil
	case <-time.After(20 * time.Second):
		return false, fail("تعذر التحقق من حالة الطالب؛ اتصل بالرئيسي ثم استكمل الإرسال.", 409)
	case <-ctx.Done():
		return false, ctx.Err()
	}
}

func (c *centerAbsenceChecks) list() []M {
	c.mu.Lock()
	defer c.mu.Unlock()
	rows := make([]M, 0, len(c.pending))
	for id, check := range c.pending {
		rows = append(rows, M{"requestId": id, "studentId": check.studentID})
	}
	return rows
}

func (c *centerAbsenceChecks) resolve(body M) error {
	decisions, ok := body["decisions"].(M)
	hostID := str(body["hostId"])
	if !ok || hostID == "" || len(decisions) > 32 {
		return fail("تعذر تأكيد حالة المستلمين.", 400)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	for id, raw := range decisions {
		active, valid := raw.(bool)
		check, exists := c.pending[id]
		if !valid || !exists || (check.hostID != "" && check.hostID != hostID) {
			continue
		}
		delete(c.pending, id)
		check.result <- active
	}
	return nil
}
