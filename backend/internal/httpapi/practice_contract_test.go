package httpapi

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
)

// M09 freezes the public shapes before the Practice handlers land.
func TestPracticeContract(t *testing.T) {
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	for _, route := range []string{
		"GET /summary", "POST /preview", "POST /sessions", "GET /sessions/current",
		"GET /sessions/{sessionId}", "POST /sessions/{sessionId}/reveal",
		"POST /sessions/{sessionId}/rate", "POST /sessions/{sessionId}/undo",
		"POST /sessions/{sessionId}/pause", "POST /sessions/{sessionId}/resume",
		"POST /sessions/{sessionId}/end", "POST /sessions/{sessionId}/takeover",
		"POST /sessions/{sessionId}/close-results", "GET /sessions/{sessionId}/results",
	} {
		method, path, _ := strings.Cut(route, " ")
		item := spec.Paths.Find("/practice" + path)
		if item == nil || item.GetOperation(method) == nil {
			t.Fatal("missing", route)
		}
		op := item.GetOperation(method)
		key := op.Parameters.GetByInAndName("header", "Idempotency-Key")
		if (key != nil && key.Required) != (method == "POST" && path != "/preview") {
			t.Fatal("idempotency header mismatch", route)
		}
	}
	const id = "00000000-0000-4000-8000-000000000001"
	for _, tc := range []struct {
		schema, body string
		valid        bool
	}{
		{"PracticeCustomConfig", `{"workflow":"CUSTOM","languageCode":"ko-KR","direction":"MIXED","size":"ALL"}`, true},
		{"PracticeDailyConfig", `{"workflow":"DAILY_REVIEW","languageCode":"ko-KR","direction":"MIXED","size":"ALL","filters":{}}`, false},
		{"PracticeRate", `{"attemptId":"` + id + `","expectedVersion":1,"controllerToken":"` + id + `","rating":"GOOD"}`, true},
		{"PracticeRate", `{"expectedVersion":1,"rating":"GOOD"}`, false},
		{"PracticeTakeover", `{"expectedVersion":3,"expectedControllerEpoch":2}`, true},
		{"PracticeTakeover", `{"expectedVersion":3}`, false},
	} {
		var value any
		if err := json.Unmarshal([]byte(tc.body), &value); err != nil {
			t.Fatal(err)
		}
		err := spec.Components.Schemas[tc.schema].Value.VisitJSON(value)
		if (err == nil) != tc.valid {
			t.Errorf("%s %s: %v", tc.schema, tc.body, err)
		}
	}
}
