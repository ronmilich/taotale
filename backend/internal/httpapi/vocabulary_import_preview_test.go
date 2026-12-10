package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/routers"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/tts"
)

const importPreviewPath = "/import/vocabulary/preview"

func sendImportPreview(api http.Handler, body io.Reader, contentType string) (*http.Request, *httptest.ResponseRecorder) {
	req := httptest.NewRequest(http.MethodPost, "http://localhost/api/v1"+importPreviewPath, body)
	req.Header.Set("Content-Type", contentType)
	res := httptest.NewRecorder()
	api.ServeHTTP(res, req)
	return req, res
}

func importPreviewContractRoute(t *testing.T) *routers.Route {
	t.Helper()
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	path := spec.Paths.Find(importPreviewPath)
	return &routers.Route{Spec: spec, Path: importPreviewPath, PathItem: path, Operation: path.Post}
}

func TestVocabularyImportPreviewRequest(t *testing.T) {
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, nil)
	route := importPreviewContractRoute(t)
	wrap := func(entries string) string { return `{"languageCode":"zh-CN","entries":` + entries + "}" }
	arrayPrefix := `[{"word":"字"}`
	exactArray := arrayPrefix + strings.Repeat(" ", importArrayBytes-len(arrayPrefix)-1) + "]"
	exactBody := wrap(exactArray)
	exactBody += strings.Repeat(" ", importEnvelopeBytes-len(exactBody))
	for _, tc := range []struct {
		name, body, issue string
		status            int
	}{
		{"500 rows", wrap("[" + strings.Repeat("0,", 499) + "0]"), "", 503},
		{"501 rows", wrap("[" + strings.Repeat("0,", 500) + "0]"), "ROW_LIMIT", 400},
		{"empty array", wrap("[]"), "ROW_LIMIT", 400},
		{"non-array entries", wrap("null"), "INVALID_TYPE", 400},
		{"root array", "[]", "INVALID_TYPE", 400},
		{"missing entries", `{"languageCode":"zh-CN"}`, "REQUIRED", 400},
		{"missing language", `{"entries":[{}]}`, "REQUIRED", 400},
		{"unsupported language", `{"languageCode":"xx","entries":[{}]}`, "INVALID_LANGUAGE", 400},
		{"duplicate language", `{"languageCode":"zh-CN","languageCode":"ko-KR","entries":[{}]}`, "DUPLICATE_FIELD", 400},
		{"duplicate entries", `{"languageCode":"ko-KR","entries":[{}],"entries":[{}]}`, "DUPLICATE_FIELD", 400},
		{"case-sensitive envelope", `{"LanguageCode":"zh-CN","entries":[{}]}`, "UNKNOWN_FIELD", 400},
		{"malformed", "{\n  \"entries\": [}", "INVALID_VALUE", 400},
		{"invalid UTF-8", wrap("[\"\xff\"]"), "INVALID_VALUE", 400},
		{"unpaired Unicode escape", wrap(`["\uD800"]`), "INVALID_VALUE", 400},
		{"exact source and envelope limits", exactBody, "", 503},
		{"oversized source", wrap(exactArray[:len(exactArray)-1] + " ]"), "", 413},
		{"oversized envelope", exactBody + " ", "", 413},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, streamed := range []bool{false, true} {
				var reader io.Reader = strings.NewReader(tc.body)
				if streamed {
					reader = io.NopCloser(reader)
				}
				req, res := sendImportPreview(api, reader, "application/json")
				requireContractResponse(t, req, route, res, tc.status)
				if tc.issue != "" && !strings.Contains(res.Body.String(), `"code":"`+tc.issue+`"`) {
					t.Fatalf("wanted issue %s: %s", tc.issue, res.Body)
				}
				if tc.name == "malformed" && !strings.Contains(res.Body.String(), "line 2, column 15") {
					t.Fatalf("expected a syntax location: %s", res.Body)
				}
			}
		})
	}
	req, res := sendImportPreview(api, strings.NewReader(wrap("[{}]")), "text/plain")
	requireContractResponse(t, req, route, res, http.StatusUnsupportedMediaType)
	assertAPIError(t, res, 415, "UNSUPPORTED_MEDIA_TYPE")
}

type importPreviewQueryTrace struct{ queries []string }

func (trace *importPreviewQueryTrace) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	trace.queries = append(trace.queries, data.SQL)
	return ctx
}

func (*importPreviewQueryTrace) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func TestVocabularyImportPreviewPostgres(t *testing.T) {
	pool, _ := libraryTestDatabase(t)
	ctx := t.Context()
	var suffix string
	if err := pool.QueryRow(ctx, "SELECT gen_random_uuid()::text").Scan(&suffix); err != nil {
		t.Fatal(err)
	}
	display := "Cafe\u0301\u00a0\t" + suffix
	key := "Café " + suffix
	var id string
	if err := pool.QueryRow(ctx, `
		INSERT INTO public.vocabulary_entries (user_id, language_code, word, normalized_word_key, reading, meaning, status)
		SELECT id, 'zh-CN', $1, $2, NULL, 'Existing meaning', 'ACQUIRED' FROM public.users WHERE singleton
		RETURNING id::text`, display, key).Scan(&id); err != nil {
		t.Fatal(err)
	}
	var topicID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO public.vocabulary_topics (user_id, vocabulary_entry_id, topic_id)
		SELECT user_id, $1, id FROM public.topics WHERE system_key = 'history' RETURNING topic_id::text`, id).Scan(&topicID); err != nil {
		t.Fatal(err)
	}

	// The preview connection defaults to read-only. Trace its statements as
	// well, including the transaction options and set-based duplicate lookup.
	config, err := pgxpool.ParseConfig(os.Getenv("TAOTALE_TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.RuntimeParams["default_transaction_read_only"] = "on"
	trace := &importPreviewQueryTrace{}
	config.ConnConfig.Tracer = trace
	readonly, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer readonly.Close()
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, &persistence.Library{Pool: readonly})
	contract := importPreviewContractRoute(t)
	preview := func(language string, entries []any) importPreview {
		t.Helper()
		body, err := json.Marshal(map[string]any{"languageCode": language, "entries": entries})
		if err != nil {
			t.Fatal(err)
		}
		trace.queries = nil
		req, res := sendImportPreview(api, strings.NewReader(string(body)), "application/json")
		requireContractResponse(t, req, contract, res, 200)
		allowed := []string{"begin isolation level repeatable read read only", "-- name: ListEnabledLanguages", "-- name: FindVocabularyByKeys", "-- name: GetVocabularyTopics", "commit"}
		switch len(trace.queries) {
		case 3:
			allowed = append(allowed[:2], allowed[4:]...) // No lookup when every identity is unusable.
		case 4:
			allowed = append(allowed[:3], allowed[4:]...) // No Topic query without database matches.
		}
		if len(trace.queries) != len(allowed) {
			t.Fatalf("unexpected preview SQL: %v", trace.queries)
		}
		for i, prefix := range allowed {
			if !strings.HasPrefix(trace.queries[i], prefix) {
				t.Fatalf("unexpected preview statement: %s", trace.queries[i])
			}
		}
		var result importPreview
		if err := json.Unmarshal(res.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}

	newWord := "新詞 " + suffix
	entries := []any{
		map[string]any{"word": "　" + display + " ", "meaning": nil},
		map[string]any{"word": key},
		map[string]any{"word": key, "readingSystem": "pinyin"},
		map[string]any{"word": newWord, "note": false},
		map[string]any{"word": newWord},
		map[string]any{"word": newWord, "meaning": ""},
		nil,
	}
	result := preview("zh-CN", entries)
	if result.LanguageCode != "zh-CN" || result.Total != len(entries) || len(result.Rows) != len(entries) ||
		result.Counts != (importPreviewCounts{New: 1, Duplicate: 1, InternalDuplicate: 2, Invalid: 3}) {
		t.Fatalf("unexpected preview summary: %+v", result)
	}
	for i, expected := range []string{"DUPLICATE", "INTERNAL_DUPLICATE", "INVALID", "INVALID", "NEW", "INTERNAL_DUPLICATE", "INVALID"} {
		row := result.Rows[i]
		if row.RowID != i || row.Classification != expected || row.SelectedByDefault != (i == 4) {
			t.Fatalf("row %d: %+v", i, row)
		}
		if i < 3 {
			dup := row.Duplicate
			if row.NormalizedWordKey != key || row.CollisionGroup != key || dup == nil || dup.Entry.ID.String() != id ||
				dup.Entry.Word != display || dup.Entry.Status != "ACQUIRED" || dup.Entry.Reading.Valid ||
				dup.Entry.Meaning.String != "Existing meaning" || len(dup.Entry.TopicIDs) != 1 ||
				dup.Entry.TopicIDs[0].String() != topicID || dup.MetadataToken != result.Rows[0].Duplicate.MetadataToken {
				t.Fatalf("row %d lost database or internal collision information: %+v", i, row)
			}
		}
		if i >= 3 && i <= 5 && (row.CollisionGroup != newWord || row.Duplicate != nil) {
			t.Fatalf("unexpected new-word collision: %+v", row)
		}
	}
	if issue := result.Rows[2].Issues[0]; issue.Path != "/readingSystem" || issue.Code != "UNKNOWN_FIELD" {
		t.Fatal(issue)
	}

	entries[4] = map[string]any{"word": key}
	edited := preview("zh-CN", entries).Rows[4]
	if edited.RowID != 4 || edited.Duplicate == nil || edited.SelectedByDefault {
		t.Fatalf("edited spelling must be reviewed as an existing duplicate: %+v", edited)
	}
	korean := preview("ko-KR", []any{map[string]any{"word": key}}).Rows[0]
	if korean.Duplicate != nil || !korean.SelectedByDefault || korean.Classification != "NEW" {
		t.Fatalf("Mandarin entry leaked into Korean preview: %+v", korean)
	}
	invalid := preview("zh-CN", []any{nil, map[string]any{"word": " "}})
	if invalid.Counts.Invalid != 2 || invalid.Rows[0].SelectedByDefault || invalid.Rows[1].SelectedByDefault {
		t.Fatalf("all invalid rows must remain reviewable: %+v", invalid)
	}

	maximum := make([]any, importEntryLimit)
	for i := range maximum {
		word := fmt.Sprintf("%s %d", newWord, i)
		base := fmt.Sprintf(`{"word":"%s","note":""}`, word)
		size := 1999
		if i == len(maximum)-1 {
			size--
		}
		maximum[i] = map[string]string{"word": word, "note": strings.Repeat("x", size-len(base))}
	}
	encoded, err := json.Marshal(maximum)
	if err != nil || len(encoded) != importArrayBytes {
		t.Fatalf("expected exact array limit, got %d bytes: %v", len(encoded), err)
	}
	if counts := preview("zh-CN", maximum).Counts; counts.New != len(maximum) {
		t.Fatal(counts)
	}

	// A recognized language can still be disabled in the persisted catalog.
	const disableKorean = "UPDATE public.learning_languages SET enabled = $1 WHERE code = 'ko-KR'"
	if _, err := pool.Exec(ctx, disableKorean, false); err != nil {
		t.Fatal(err)
	}
	defer func() {
		restore, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, err := pool.Exec(restore, disableKorean, true); err != nil {
			t.Error(err)
		}
	}()
	req, res := sendImportPreview(api, strings.NewReader(`{"languageCode":"ko-KR","entries":[null]}`), "application/json")
	requireContractResponse(t, req, contract, res, 400)
	if !strings.Contains(res.Body.String(), "INVALID_LANGUAGE") {
		t.Fatal(res.Body.String())
	}
}
