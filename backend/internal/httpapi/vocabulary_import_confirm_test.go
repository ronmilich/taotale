package httpapi

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/routers"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"taotale/backend/internal/persistence"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/tts"
)

const confirmPath = "/import/vocabulary/confirm"

func TestVocabularyImportConfirmValidation(t *testing.T) {
	const validRow = `{"rowId":1,"entry":{"word":"sample","note":null},"expectedAction":"CREATE"}`
	const body = `{"languageCode":"zh-CN","reviewedCount":2,"appendToExisting":false,"topicIds":[],"rows":[` + validRow + `]}`
	intent, err := parseImportConfirmation([]byte(body))
	if err != nil || intent.IntentHash != "b6d3f9856c0bc3ccbf856ff2a6387189d4a94d087f1c99f0a62c3f9dcefd10ed" {
		t.Fatalf("incompatible v1 replay hash %s: %v", intent.IntentHash, err)
	}
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, nil)
	f := confirmFixture{api: api}
	for _, tc := range []struct{ name, old, replacement string }{
		{"extra envelope field", `"languageCode":`, `"ownerId":1,"languageCode":`},
		{"mis-cased field", "reviewedCount", "ReviewedCount"},
		{"null selection", "[" + validRow + "]", "null"},
		{"empty selection", "[" + validRow + "]", "[]"},
		{"repeated field", `"rowId":1`, `"rowId":0,"rowId":1`},
		{"repeated row", validRow, validRow + "," + strings.Replace(validRow, "sample", "other", 1)},
		{"normalized collision", validRow, validRow + `,{"rowId":0,"expectedAction":"CREATE","entry":{"word":"　sample "}}`},
		{"unreviewed row", `"rowId":1`, `"rowId":2`},
		{"missing row id", `"rowId":1,`, ""},
		{"missing option", `"appendToExisting":false,`, ""},
		{"null option", `"appendToExisting":false`, `"appendToExisting":null`},
		{"over-limit count", `"reviewedCount":2`, `"reviewedCount":501`},
		{"invalid language", `"zh-CN"`, `"fr-FR"`},
		{"invalid topic", `"topicIds":[]`, `"topicIds":[42]`},
		{"null topics", `"topicIds":[]`, `"topicIds":null`},
		{"duplicate topics", `"topicIds":[]`, `"topicIds":["` + contractID + `","` + contractID + `"]`},
		{"invalid action", `"CREATE"`, `"SKIP"`},
		{"missing update proof", `"CREATE"`, `"UPDATE"`},
		{"create with update proof", `"CREATE"`, `"CREATE","metadataToken":""`},
		{"invalid update proof", `"CREATE"`, `"UPDATE","expectedId":"` + contractID + `","metadataToken":"bad"`},
		{"unsupported metadata", `"note":null`, `"readingSystem":"pinyin"`},
		{"tampered status", `"note":null`, `"status":"ACQUIRED"`},
		{"invalid word", `"sample"`, `null`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := strings.Replace(body, tc.old, tc.replacement, 1)
			_, res := f.request(contractID, []byte(raw))
			assertAPIError(t, res, 400, "VALIDATION_ERROR")
		})
	}
	for _, key := range []string{"", "invalid"} {
		_, res := f.request(key, []byte(body))
		assertAPIError(t, res, 400, "VALIDATION_ERROR")
	}
	entry := `{"word":"字"` + strings.Repeat(" ", importArrayBytes-len(`{"word":"字"}`)-2) + "}"
	boundary := strings.Replace(body, `{"word":"sample","note":null}`, entry, 1)
	_, res := f.request(contractID, []byte(boundary))
	assertAPIError(t, res, 503, "SERVICE_UNAVAILABLE") // Exact budget reaches storage.
	_, res = f.request(contractID, []byte(strings.Replace(boundary, entry, entry[:len(entry)-1]+" }", 1)))
	assertAPIError(t, res, 413, "PAYLOAD_TOO_LARGE")
}

func TestVocabularyImportConfirmIssues(t *testing.T) {
	f := newConfirmFixture(t, nil)
	for _, id := range []int{0, 7} {
		row := createRow(id, "字")
		row["entry"] = map[string]any{"word": "字", "reading": 42, "a/b~": true}
		body := confirmBody(row)
		body["reviewedCount"] = 8
		result := f.check(t, fixtureUUID(), body, 400)
		details := result["error"].(map[string]any)["details"].(map[string]any)
		issues := details["issues"].([]any)
		if details["rowId"] != float64(id) || len(issues) != 2 {
			t.Fatal(details)
		}
		want := map[string]string{"/reading": "INVALID_TYPE", "/a~1b~0": "UNKNOWN_FIELD"}
		for _, value := range issues {
			issue := value.(map[string]any)
			path := issue["path"].(string)
			if issue["code"] != want[path] {
				t.Fatal(issue)
			}
			delete(want, path)
		}
	}
	f.checkInvalidLanguage(t, "fr-FR")
}

func (f confirmFixture) checkInvalidLanguage(t *testing.T, language string) {
	t.Helper()
	body := confirmBody(createRow(0, "字"))
	body["languageCode"] = language
	result := f.check(t, fixtureUUID(), body, 400)
	details := result["error"].(map[string]any)["details"].(map[string]any)
	issue := details["issues"].([]any)[0].(map[string]any)
	if details["rowId"] != nil || issue["path"] != "/languageCode" || issue["code"] != "INVALID_LANGUAGE" {
		t.Fatal(details)
	}
}

type confirmFixture struct {
	pool  *pgxpool.Pool
	api   http.Handler
	store *persistence.Library
	route *routers.Route
}

func fixtureUUID() string {
	var id [16]byte
	rand.Read(id[:])
	id[6] = id[6]&15 | 64
	id[8] = id[8]&63 | 128
	return (pgtype.UUID{Bytes: id, Valid: true}).String()
}

func createRow(id int, word string) map[string]any {
	return map[string]any{"rowId": id, "entry": map[string]any{"word": word}, "expectedAction": "CREATE"}
}

func updateRow(id int, word queries.VocabularyEntry, fields map[string]any) map[string]any {
	fields["word"] = word.Word
	return map[string]any{"rowId": id, "entry": fields, "expectedAction": "UPDATE", "expectedId": word.ID.String(), "metadataToken": persistence.ImportMetadataToken(word)}
}

func confirmBody(rows ...map[string]any) map[string]any {
	return map[string]any{"languageCode": "zh-CN", "reviewedCount": len(rows), "rows": rows, "appendToExisting": false, "topicIds": []string{}}
}

func (f confirmFixture) request(key string, data []byte) (*http.Request, *httptest.ResponseRecorder) {
	req := httptest.NewRequest("POST", "http://localhost/api/v1"+confirmPath, bytes.NewReader(data))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", key)
	res := httptest.NewRecorder()
	f.api.ServeHTTP(res, req)
	return req, res
}

func (f confirmFixture) check(t *testing.T, key string, body map[string]any, status int) map[string]any {
	t.Helper()
	data, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	req, res := f.request(key, data)
	requireContractResponse(t, req, f.route, res, status)
	var result map[string]any
	if err := json.Unmarshal(res.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	return result
}

func (f confirmFixture) word(t *testing.T, word string) queries.VocabularyEntry {
	t.Helper()
	row, err := queries.New(f.pool).InsertVocabulary(t.Context(), queries.InsertVocabularyParams{LanguageCode: "zh-CN", Word: word, NormalizedWordKey: word, Status: "LEARNING",
		Reading: pgtype.Text{String: "reading", Valid: true}, Meaning: pgtype.Text{String: "meaning", Valid: true}, Note: pgtype.Text{String: "original", Valid: true}})
	if err != nil {
		t.Fatal(err)
	}
	return row
}

func newConfirmFixture(t *testing.T, pool *pgxpool.Pool) confirmFixture {
	t.Helper()
	var store *persistence.Library
	if pool != nil {
		store = &persistence.Library{Pool: pool}
	}
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, store)
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	path := spec.Paths.Find(confirmPath)
	return confirmFixture{pool, api, store, &routers.Route{Spec: spec, Path: confirmPath, PathItem: path, Operation: path.Post}}
}

func TestVocabularyImportConfirmPostgres(t *testing.T) {
	pool, _ := libraryTestDatabase(t)
	f := newConfirmFixture(t, pool)
	t.Run("disabled language", func(t *testing.T) {
		const setEnabled = "UPDATE public.learning_languages SET enabled = $1 WHERE code = 'ko-KR'"
		if _, err := pool.Exec(t.Context(), setEnabled, false); err != nil {
			t.Fatal(err)
		}
		defer func() {
			if _, err := pool.Exec(t.Context(), setEnabled, true); err != nil {
				t.Error(err)
			}
		}()
		f.checkInvalidLanguage(t, "ko-KR")
	})
	t.Run("mixed batch and replay", f.mixedReplay)
	t.Run("500 creates at the byte limit", func(t *testing.T) {
		suffix := fixtureUUID()
		rows := make([]map[string]any, importEntryLimit)
		for i := range rows {
			rows[i] = createRow(i, fmt.Sprintf("字%s-%d", suffix, i))
			entry := rows[i]["entry"].(map[string]any)
			entry["note"] = ""
			raw, err := json.Marshal(entry)
			if err != nil {
				t.Fatal(err)
			}
			size := 1999
			if i == len(rows)-1 {
				size--
			}
			entry["note"] = strings.Repeat("x", size-len(raw))
		}
		result := f.check(t, fixtureUUID(), confirmBody(rows...), 200)
		if result["created"] != float64(importEntryLimit) || result["sync"].(map[string]any)["state"] != "PENDING" {
			t.Fatal(result)
		}
	})
	t.Run("same key and different keys", f.concurrent)
	t.Run("concurrent metadata and identity", f.races)
	t.Run("Topic opt-in and limits", f.topics)
	t.Run("rollback", f.rollback)
}

func (f confirmFixture) mixedReplay(t *testing.T) {
	ctx := t.Context()
	entry := f.word(t, "Café "+fixtureUUID())
	lookup := func() persistence.VocabularyDetail {
		t.Helper()
		result, err := f.store.GetVocabulary(ctx, entry.ID)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	var topics []string
	if err := f.pool.QueryRow(ctx, "SELECT ARRAY(SELECT id::text FROM topics WHERE system_key IS NOT NULL ORDER BY id LIMIT 2)").Scan(&topics); err != nil {
		t.Fatal(err)
	}
	var item string
	if err := f.pool.QueryRow(ctx, `INSERT INTO library_items (user_id,language_code) VALUES ((SELECT id FROM users WHERE singleton),'zh-CN') RETURNING id::text`).Scan(&item); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO vocabulary_references (user_id,language_code,vocabulary_entry_id,library_item_id,manual_linked,auto_linked) VALUES ($1,'zh-CN',$2,$3,true,true)`, entry.UserID, entry.ID, item); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, "INSERT INTO vocabulary_topics VALUES ($1,$2,$3)", entry.UserID, entry.ID, topics[0]); err != nil {
		t.Fatal(err)
	}
	key, newWord := fixtureUUID(), "新 "+fixtureUUID()
	fields := map[string]any{"meaning": nil, "note": ""}
	update := updateRow(0, entry, fields)
	fields["word"] = strings.Replace(entry.Word, "Café ", "Cafe\u0301\u3000", 1)
	previewData, err := json.Marshal(map[string]any{"languageCode": "zh-CN", "entries": []any{fields, nil, map[string]any{"word": newWord}}})
	if err != nil {
		t.Fatal(err)
	}
	previewReq, previewRes := sendImportPreview(f.api, bytes.NewReader(previewData), "application/json")
	requireContractResponse(t, previewReq, importPreviewContractRoute(t), previewRes, 200)
	var preview importPreview
	if err := json.Unmarshal(previewRes.Body.Bytes(), &preview); err != nil {
		t.Fatal(err)
	}
	proof := preview.Rows[0].Duplicate
	if proof == nil || !preview.Rows[2].SelectedByDefault {
		t.Fatal(preview)
	}
	update["expectedId"], update["metadataToken"] = proof.Entry.ID.String(), proof.MetadataToken
	rows := []map[string]any{createRow(2, newWord), update}
	b := confirmBody(rows...)
	b["reviewedCount"], b["appendToExisting"], b["topicIds"] = 3, true, topics
	got := f.check(t, key, b, 200)
	if got["created"] != float64(1) || got["updated"] != float64(1) || got["skipped"] != float64(1) || got["sync"].(map[string]any)["state"] != "PENDING" {
		t.Fatal(got)
	}
	current := lookup()
	if current.ID != entry.ID || current.Word != entry.Word || current.Meaning.Valid || !current.Note.Valid || current.Note.String != "" || current.Reading != entry.Reading ||
		current.CreatedAt != entry.CreatedAt || len(current.TopicIDs) != 2 || len(current.References) != 1 || !current.References[0].ManualLinked || !current.References[0].AutoLinked {
		t.Fatalf("updated entry: %+v", current)
	}
	created, err := f.store.FindVocabulary(ctx, "zh-CN", newWord)
	if err != nil || created == nil || created.Status != "LEARNING" || len(created.TopicIDs) != 2 || created.Reading.Valid || created.Meaning.Valid {
		t.Fatalf("created entry: %+v %v", created, err)
	}
	var ids []string
	if err := f.pool.QueryRow(ctx, "SELECT created_ids::text[] FROM vocabulary_import_executions WHERE id=$1", got["importId"]).Scan(&ids); err != nil || !slices.Equal(ids, []string{created.ID.String()}) {
		t.Fatalf("work IDs %v: %v", ids, err)
	}
	// Recover a lost response after the source and work state have changed.
	if _, err := f.pool.Exec(ctx, "UPDATE vocabulary_entries SET note='later',status='ACQUIRED' WHERE id=$1", entry.ID); err != nil {
		t.Fatal(err)
	}
	if err := f.store.DeleteVocabulary(ctx, created.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, "UPDATE vocabulary_import_executions SET sync_state='COMPLETED' WHERE id=$1", got["importId"]); err != nil {
		t.Fatal(err)
	}
	slices.Reverse(rows)
	slices.Reverse(topics)
	replay := f.check(t, key, b, 200)
	if replay["importId"] != got["importId"] || replay["sync"].(map[string]any)["state"] != "COMPLETED" || lookup().Note.String != "later" {
		t.Fatal(replay)
	}
	if word, err := f.store.FindVocabulary(ctx, "zh-CN", newWord); err != nil || word != nil {
		t.Fatalf("replay recreated deleted word: %v", err)
	}
	delete(fields, "meaning")
	if code := f.check(t, key, b, 409)["error"].(map[string]any)["code"]; code != "IDEMPOTENCY_KEY_REUSED" {
		t.Fatal(code)
	}
}

func (f confirmFixture) concurrent(t *testing.T) {
	for _, sameKey := range []bool{true, false} {
		word, key := fixtureUUID(), fixtureUUID()
		data, _ := json.Marshal(confirmBody(createRow(0, word)))
		start := make(chan struct{})
		responses := make(chan *httptest.ResponseRecorder, 2)
		for i := range 2 {
			k := key
			if i == 1 && !sameKey {
				k = fixtureUUID()
			}
			go func() { <-start; _, res := f.request(k, data); responses <- res }()
		}
		close(start)
		a, b := <-responses, <-responses
		if sameKey {
			if a.Code != 200 || b.Code != 200 || a.Body.String() != b.Body.String() {
				t.Fatalf("same key: %s / %s", a.Body, b.Body)
			}
		} else if min(a.Code, b.Code) != 200 || max(a.Code, b.Code) != 409 {
			t.Fatalf("identity race: %s / %s", a.Body, b.Body)
		}
	}
	// Different valid intents competing for one fresh key have exactly one winner.
	key := fixtureUUID()
	start := make(chan struct{})
	responses := make(chan *httptest.ResponseRecorder, 2)
	for range 2 {
		data, err := json.Marshal(confirmBody(createRow(0, fixtureUUID())))
		if err != nil {
			t.Fatal(err)
		}
		go func() { <-start; _, res := f.request(key, data); responses <- res }()
	}
	close(start)
	first, second := <-responses, <-responses
	if first.Code == 409 {
		first, second = second, first
	}
	if first.Code != 200 || second.Code != 409 || !strings.Contains(second.Body.String(), "IDEMPOTENCY_KEY_REUSED") {
		t.Fatalf("same key, distinct intents: %s / %s", first.Body, second.Body)
	}
}

func (f confirmFixture) races(t *testing.T) {
	for _, change := range []string{"meaning", "status", "create"} {
		t.Run(change, func(t *testing.T) {
			ctx := t.Context()
			word := "race " + fixtureUUID()
			var row map[string]any
			if change == "create" {
				row = createRow(0, word)
			} else {
				row = updateRow(0, f.word(t, word), map[string]any{"note": "accepted"})
			}
			tx, err := f.pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(ctx)
			switch change {
			case "meaning":
				_, err = tx.Exec(ctx, "UPDATE vocabulary_entries SET meaning='edited' WHERE id=$1", row["expectedId"])
			case "status":
				_, err = tx.Exec(ctx, "UPDATE vocabulary_entries SET status='ACQUIRED' WHERE id=$1", row["expectedId"])
			case "create":
				_, err = queries.New(tx).InsertVocabulary(ctx, queries.InsertVocabularyParams{LanguageCode: "zh-CN", Word: word, NormalizedWordKey: word, Status: "ACQUIRED"})
			}
			if err != nil {
				t.Fatal(err)
			}
			blockerPID := tx.Conn().PgConn().PID()
			data, _ := json.Marshal(confirmBody(row))
			done := make(chan *httptest.ResponseRecorder, 1)
			key := fixtureUUID()
			go func() { _, res := f.request(key, data); done <- res }()
			deadline := time.Now().Add(5 * time.Second)
			for {
				var blocked bool
				if err := f.pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid)))", blockerPID).Scan(&blocked); err != nil {
					t.Fatal(err)
				}
				if blocked {
					break
				}
				if time.Now().After(deadline) {
					t.Fatal("confirmation never waited for the competing writer")
				}
				time.Sleep(10 * time.Millisecond)
			}
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			res := <-done
			if change == "status" {
				word, err := f.store.FindVocabulary(ctx, "zh-CN", word)
				if err != nil || res.Code != 200 || word.Status != "ACQUIRED" || word.Note.String != "accepted" || !strings.Contains(res.Body.String(), "NOT_REQUIRED") {
					t.Fatalf("status race: %v %s", err, res.Body)
				}
			} else {
				want := "METADATA_CHANGED"
				if change == "create" {
					want = "IDENTITY_CONFLICT"
				}
				if res.Code != 409 || !strings.Contains(res.Body.String(), want) {
					t.Fatal(res.Body.String())
				}
				f.noReceipt(t, key)
			}
		})
	}
	original := f.word(t, "recreate "+fixtureUUID())
	row := updateRow(0, original, map[string]any{"meaning": "stale"})
	if err := f.store.DeleteVocabulary(t.Context(), original.ID); err != nil {
		t.Fatal(err)
	}
	f.word(t, original.Word)
	f.check(t, fixtureUUID(), confirmBody(row), 409)
}

func (f confirmFixture) topics(t *testing.T) {
	ctx := t.Context()
	entry := f.word(t, "topics "+fixtureUUID())
	rows, err := f.pool.Query(ctx, `INSERT INTO topics (id,user_id,name,name_key,light_background,light_text,dark_background,dark_text)
		SELECT gen_random_uuid(),$1,$2::text||i,$2::text||i,'#112233','#112233','#112233','#112233' FROM generate_series(1,11) i RETURNING id::text`, entry.UserID, fixtureUUID())
	if err != nil {
		t.Fatal(err)
	}
	topics, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO vocabulary_topics SELECT $1::uuid,$2::uuid,unnest($3::text[])::uuid`, entry.UserID, entry.ID, topics[:10]); err != nil {
		t.Fatal(err)
	}
	b := confirmBody(updateRow(0, entry, map[string]any{}))
	b["topicIds"] = topics[10:]
	got := f.check(t, fixtureUUID(), b, 200)
	if got["sync"].(map[string]any)["state"] != "NOT_REQUIRED" {
		t.Fatal(got)
	}
	b["appendToExisting"] = true
	f.check(t, fixtureUUID(), b, 409)
	b["topicIds"] = topics[:1] // Re-appending an existing association is safe even at the limit.
	f.check(t, fixtureUUID(), b, 200)
	if _, err := f.pool.Exec(ctx, "DELETE FROM topics WHERE id=$1", topics[10]); err != nil {
		t.Fatal(err)
	}
	b["topicIds"] = topics[10:]
	f.check(t, fixtureUUID(), b, 409)
}

func (f confirmFixture) noReceipt(t *testing.T, key string) {
	t.Helper()
	var exists bool
	if err := f.pool.QueryRow(t.Context(), "SELECT EXISTS(SELECT 1 FROM vocabulary_import_executions WHERE idempotency_key=$1)", key).Scan(&exists); err != nil || exists {
		t.Fatalf("unexpected receipt or work for %s: %v", key, err)
	}
}

func (f confirmFixture) rollback(t *testing.T) {
	for _, stage := range []struct {
		table, event string
		deferred     bool
	}{
		{"vocabulary_entries", "INSERT", false}, {"vocabulary_entries", "UPDATE", false}, {"vocabulary_topics", "INSERT", false},
		{"vocabulary_import_executions", "INSERT", false}, {"vocabulary_import_executions", "INSERT", true},
	} {
		t.Run(fmt.Sprintf("%s-%s-deferred=%t", stage.table, stage.event, stage.deferred), func(t *testing.T) {
			ctx := t.Context()
			suffix := fixtureUUID()
			entry := f.word(t, "z "+suffix)
			created := "a " + suffix
			b := confirmBody(updateRow(0, entry, map[string]any{"meaning": nil}), createRow(1, created))
			var topic string
			if err := f.pool.QueryRow(ctx, "SELECT id::text FROM topics WHERE system_key='history'").Scan(&topic); err != nil {
				t.Fatal(err)
			}
			b["topicIds"] = []string{topic}
			b["appendToExisting"] = true
			// Restrict the trigger to this request's words, Topic or receipt.
			key := fixtureUUID()
			name := pgx.Identifier{"m03_" + strings.ReplaceAll(suffix, "-", "")}.Sanitize()
			condition := "NEW.word IN ('" + created + "','z " + suffix + "')"
			if stage.table == "vocabulary_topics" {
				condition = "NEW.vocabulary_entry_id = '" + entry.ID.String() + "'::uuid"
			}
			if stage.table == "vocabulary_import_executions" {
				condition = "NEW.idempotency_key = '" + key + "'::uuid"
			}
			kind, timing := "TRIGGER", ""
			if stage.deferred {
				kind, timing = "CONSTRAINT TRIGGER", " DEFERRABLE INITIALLY DEFERRED"
			}
			ddl := fmt.Sprintf("CREATE FUNCTION %s() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced M03 failure'; END $$; CREATE %s %s AFTER %s ON %s%s FOR EACH ROW WHEN (%s) EXECUTE FUNCTION %s()", name, kind, name, stage.event, stage.table, timing, condition, name)
			if _, err := f.pool.Exec(ctx, ddl); err != nil {
				t.Fatal(err)
			}
			defer func() {
				if _, err := f.pool.Exec(ctx, "DROP FUNCTION "+name+"() CASCADE"); err != nil {
					t.Error(err)
				}
			}()
			f.check(t, key, b, 503)
			f.noReceipt(t, key)
			if got, err := f.store.FindVocabulary(ctx, "zh-CN", created); err != nil || got != nil {
				t.Fatalf("leaked creation: %v", err)
			}
			if got, err := f.store.GetVocabulary(ctx, entry.ID); err != nil || got.Meaning != entry.Meaning || len(got.TopicIDs) != 0 || got.UpdatedAt != entry.UpdatedAt {
				t.Fatalf("partial update: %+v %v", got, err)
			}
		})
	}
}
