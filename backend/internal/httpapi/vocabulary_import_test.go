package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
)

func TestVocabularyImportPresence(t *testing.T) {
	for _, property := range []string{"reading", "meaning", "note"} {
		for _, value := range []string{"", "null", `""`, `"한字"`} {
			raw := `{"word":" Cafe\u0301\u00a0 字 "`
			if value != "" {
				raw += `,"` + property + `":` + value
			}
			raw += "}"
			row, issues := decodeImportEntry([]byte(raw))
			if len(issues) != 0 {
				t.Fatal(issues)
			}
			encoded, err := json.Marshal(row)
			var before, after map[string]any
			if err != nil || json.Unmarshal([]byte(raw), &before) != nil || json.Unmarshal(encoded, &after) != nil || !reflect.DeepEqual(before, after) {
				t.Fatalf("presence lost: %s -> %s", raw, encoded)
			}
			patch, issue := row.validatedContent()
			set := map[string]bool{"reading": patch.SetReading, "meaning": patch.SetMeaning, "note": patch.SetNote}
			text := map[string]pgtype.Text{"reading": patch.Reading, "meaning": patch.Meaning, "note": patch.Note}
			if issue != nil || patch.NormalizedWordKey.String != "Café 字" || set[property] != (value != "") ||
				text[property].Valid != (value != "" && value != "null") {
				t.Fatalf("unexpected patch for %s: %+v", raw, patch)
			}
		}
	}
}

func TestVocabularyImportRowValidation(t *testing.T) {
	for _, tc := range []struct{ raw, path, code string }{
		{`1`, "", "INVALID_TYPE"}, {`{}`, "/word", "REQUIRED"},
		{`{"word":" "}`, "/word", "INVALID_VALUE"}, {`{"word":"a","meaning":7}`, "/meaning", "INVALID_TYPE"},
		{`{"word":"a","Word":"b"}`, "/Word", "UNKNOWN_FIELD"}, {`{"word":"a","word":"b"}`, "/word", "DUPLICATE_FIELD"},
		{`{"word":"a","status":"ACQUIRED"}`, "/status", "UNKNOWN_FIELD"},
		{`{"word":"财政","reading":"cái zhèng","readingSystem":"pinyin"}`, "/readingSystem", "UNKNOWN_FIELD"},
		{`{"word":"a","note":"\u0000"}`, "/note", "INVALID_VALUE"},
		{fmt.Sprintf(`{"word":"a","reading":"%s"}`, strings.Repeat("😀", 161)), "/reading", "INVALID_VALUE"},
		{fmt.Sprintf(`{"word":"%s"}`, strings.Repeat("한", 121)), "/word", "INVALID_VALUE"},
	} {
		_, issues := decodeImportEntry([]byte(tc.raw))
		if len(issues) == 0 || issues[0].Path != tc.path || issues[0].Code != tc.code {
			t.Fatalf("%s: %+v", tc.raw, issues)
		}
	}
}

func TestVocabularyImportMetadataToken(t *testing.T) {
	row := queries.VocabularyEntry{LanguageCode: "zh-CN", Word: "字", NormalizedWordKey: "字"}
	original := persistence.ImportMetadataToken(row)
	row.Status = "ACQUIRED"
	row.UpdatedAt.Valid = true
	if persistence.ImportMetadataToken(row) != original {
		t.Fatal("status or timestamp changed the token")
	}
	for _, change := range []func(*queries.VocabularyEntry){
		func(r *queries.VocabularyEntry) { r.ID.Valid = true },
		func(r *queries.VocabularyEntry) { r.UserID.Valid = true },
		func(r *queries.VocabularyEntry) { r.LanguageCode = "ko-KR" },
		func(r *queries.VocabularyEntry) { r.Word += "字" },
		func(r *queries.VocabularyEntry) { r.NormalizedWordKey += "字" },
		func(r *queries.VocabularyEntry) { r.Reading.Valid = true },
		func(r *queries.VocabularyEntry) { r.Meaning.Valid = true },
		func(r *queries.VocabularyEntry) { r.Note.Valid = true },
	} {
		changed := row
		change(&changed)
		if persistence.ImportMetadataToken(changed) == original {
			t.Fatal("identity or nullable metadata change missed")
		}
	}
}

func TestVocabularyImportArrayLimits(t *testing.T) {
	// A valid UTF-8 array with a partial ASCII tail hits the exact byte cap.
	base := `[{"word":"字"}`
	atLimit := base + strings.Repeat(" ", importArrayBytes-len(base)-1) + "]"
	for _, tc := range []struct {
		raw   string
		count int
		err   error
	}{
		{atLimit, 1, nil}, {atLimit + " ", 0, errImportArraySize},
		{"[" + strings.Repeat("1,", 499) + "1]", 500, nil},
		{"[" + strings.Repeat("1,", 500) + "1]", 0, errImportRowCount},
		{"[]", 0, errImportRowCount}, {"null", 0, errImportArray}, {"[", 0, errImportArray},
		{`["\ud800"]`, 0, errImportArray}, {"[0,{},null]", 3, nil},
	} {
		rows, err := importArrayRows([]byte(tc.raw))
		if !errors.Is(err, tc.err) || len(rows) != tc.count {
			t.Fatalf("%d bytes: %d rows, %v", len(tc.raw), len(rows), err)
		}
	}
}

func TestVocabularyImportEnvelopeLimits(t *testing.T) {
	router := gin.New()
	router.Use(limitJSON)
	for _, path := range []string{"/api/v1/import/vocabulary/preview", "/api/v1/import/vocabulary/confirm", "/api/v1/vocabulary", "/api/v1/import/vocabulary/:importId/sync/retry"} {
		router.POST(path, func(c *gin.Context) {
			var input struct{ Word string }
			if DecodeJSON(c, &input) {
				c.Status(204)
			}
		})
	}
	for _, tc := range []struct {
		path  string
		limit int
	}{
		{"/api/v1/import/vocabulary/preview", importEnvelopeBytes}, {"/api/v1/import/vocabulary/confirm", importEnvelopeBytes},
		{"/api/v1/vocabulary", MaxJSONBytes}, {"/api/v1/import/vocabulary/example/sync/retry", MaxJSONBytes},
	} {
		exact := `{"word":"字"}`
		exact += strings.Repeat(" ", tc.limit-len(exact))
		for _, streamed := range []bool{false, true} {
			for _, extra := range []bool{false, true} {
				body, want := exact, 204
				if extra {
					body += " "
					want = 413
				}
				var src io.Reader = strings.NewReader(body)
				if streamed {
					src = io.NopCloser(src)
				}
				req := httptest.NewRequest("POST", tc.path, src)
				req.Header.Set("Content-Type", "application/json")
				res := httptest.NewRecorder()
				router.ServeHTTP(res, req)
				if res.Code != want {
					t.Fatalf("%s streamed=%v bytes=%d returned %d", tc.path, streamed, len(body), res.Code)
				}
			}
		}
	}
}

func TestVocabularyImportFullSelectionFitsTransport(t *testing.T) {
	rows := make([]importSelection, 500)
	entries := make([]json.RawMessage, len(rows))
	topics := make([]string, 10)
	for i := range topics {
		topics[i] = fmt.Sprintf("00000000-0000-4000-8000-%012d", i)
	}
	for i := range rows {
		// 499 entries of 1999 bytes and one of 1998, plus JSON framing.
		size := 1999
		if i == len(rows)-1 {
			size = 1998
		}
		prefix := fmt.Sprintf(`{"word":"字%d","note":"`, i)
		entries[i] = json.RawMessage(prefix + strings.Repeat("x", size-len(prefix)-2) + `"}`)
		rows[i] = importSelection{&i, entries[i], "UPDATE", topics[0], strings.Repeat("0", 64)}
	}
	external, err := json.Marshal(entries)
	if err != nil || len(external) != importArrayBytes {
		t.Fatalf("array length %d", len(external))
	}
	if _, err := importArrayRows(external); err != nil {
		t.Fatal(err)
	}
	if err := importSelectionBudget(rows); err != nil {
		t.Fatal(err)
	}
	body, err := json.Marshal(map[string]any{"languageCode": "zh-CN", "rows": rows, "reviewedCount": 500, "topicIds": topics, "appendToExisting": true})
	if err != nil || len(body) > importEnvelopeBytes {
		t.Fatalf("confirm envelope %d bytes: %v", len(body), err)
	}
	rows[0].Entry = append(rows[0].Entry[:len(rows[0].Entry)-1], ' ', '}')
	if err := importSelectionBudget(rows); !errors.Is(err, errImportArraySize) {
		t.Fatalf("one extra byte: %v", err)
	}
}

func TestVocabularyImportContract(t *testing.T) {
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	for path, id := range map[string]string{
		"/import/vocabulary/preview":               "previewVocabularyImport",
		"/import/vocabulary/confirm":               "confirmVocabularyImport",
		"/import/vocabulary/{importId}/sync/retry": "retryVocabularyImportSync",
	} {
		item := spec.Paths.Find(path)
		if item == nil || item.Post == nil || item.Post.OperationID != id {
			t.Fatalf("missing %s", id)
		}
	}
	for _, tc := range []struct {
		schema, raw string
		valid       bool
	}{
		{"VocabularyImportPreviewRequest", `{"languageCode":"ko-KR","entries":[null,12,{"wrong":true}]}`, true},
		{"VocabularyImportPreviewRequest", `{"languageCode":"ko-KR","entries":[]}`, false},
		{"VocabularyImportEntry", `{"word":"财政","reading":null,"meaning":""}`, true},
		{"VocabularyImportEntry", `{"word":"财政","status":"ACQUIRED"}`, false},
		{"VocabularyImportEntry", `{"word":"财政","readingSystem":null}`, false},
		{"VocabularyImportConfirmRequest", `{"languageCode":"zh-CN","rows":[{"rowId":0,"entry":{"word":"财政"},"expectedAction":"CREATE"}],"reviewedCount":1,"topicIds":[],"appendToExisting":false}`, true},
		{"VocabularyImportConfirmRequest", `{"languageCode":"zh-CN","rows":[{"rowId":0,"entry":{"word":"财政"},"expectedAction":"UPDATE"}],"reviewedCount":1,"topicIds":[],"appendToExisting":false}`, false},
	} {
		var value any
		if err := json.Unmarshal([]byte(tc.raw), &value); err != nil {
			t.Fatal(err)
		}
		err := spec.Components.Schemas[tc.schema].Value.VisitJSON(value)
		if (err == nil) != tc.valid {
			t.Fatalf("%s: %s: %v", tc.schema, tc.raw, err)
		}
	}
}
