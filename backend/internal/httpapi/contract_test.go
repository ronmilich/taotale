package httpapi

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/getkin/kin-openapi/routers"
	"github.com/jackc/pgx/v5/pgtype"
	"taotale/backend/internal/persistence/queries"
	"taotale/backend/internal/tts"
)

func TestOpenAPIConformance(t *testing.T) {
	spec, err := openapi3.NewLoader().LoadFromFile("../../api/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	if err := spec.Validate(t.Context()); err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.DiscardHandler)
	catalog := contractCatalog(t)
	good := func(context.Context) error { return nil }
	healthy := Router(HealthChecks{Database: good, Schema: good, Media: good, ExpectedSchemaRevision: 9}, logger, "", catalog, nil, tts.Mock{}, nil)
	storageError := errors.New("private catalog error")
	checkFailure := func(context.Context) error { return storageError }
	unavailable := Router(HealthChecks{Database: checkFailure, Schema: checkFailure, Media: good}, logger, "", fixtureCatalog{err: storageError}, nil, tts.NewAzure("speech-key-canary", "private-region-canary", "/private/worker-canary", 0), nil)

	operations := make(map[string]*routers.Route)
	for template, item := range spec.Paths.Map() {
		for method, operation := range item.Operations() {
			servers := spec.Servers
			if len(item.Servers) > 0 {
				servers = item.Servers
			}
			if operation.Servers != nil {
				servers = *operation.Servers
			}
			for _, server := range servers {
				key := method + " " + strings.NewReplacer("{seriesId}", ":seriesId", "{itemId}", ":itemId", "{revisionId}", ":revisionId", "{topicId}", ":topicId", "{generationId}", ":generationId", "{imageId}", ":imageId", "{vocabularyId}", ":vocabularyId", "{importId}", ":importId", "{sessionId}", ":sessionId").Replace(path.Join(server.URL, template))
				if operations[key] != nil {
					t.Fatalf("duplicate contract route %s", key)
				}
				operations[key] = &routers.Route{Spec: spec, Server: server, Path: template, PathItem: item, Method: method, Operation: operation}
			}
		}
	}
	for _, route := range healthy.Routes() {
		key := route.Method + " " + route.Path
		contractRoute := operations[key]
		if contractRoute == nil {
			t.Errorf("Gin route %s is missing from OpenAPI", key)
			continue
		}
		delete(operations, key)
		if contractRoute.Operation.Extensions["x-contract-only"] == true {
			t.Errorf("implemented operation %s must remove x-contract-only", key)
		}
		t.Run(key, func(t *testing.T) {
			url := "http://127.0.0.1" + strings.NewReplacer(":seriesId", contractID, ":itemId", contractID, ":revisionId", contractID, ":topicId", contractID, ":generationId", contractID, ":imageId", contractID, ":vocabularyId", contractID, ":importId", contractID, ":sessionId", contractID).Replace(route.Path)
			operation := contractRoute.Operation.OperationID
			var body string
			status := http.StatusOK
			practiceMutation := false
			switch operation {
			case "getCurrentPractice", "getPracticeSession", "getPracticeResults":
				status = http.StatusServiceUnavailable
			case "startPractice":
				practiceMutation = true
				body, status = `{"sessionId":"`+contractID+`","config":{"languageCode":"ko-KR","workflow":"DAILY_REVIEW","direction":"RECOGNITION","size":"30"}}`, http.StatusServiceUnavailable
			case "takeoverPracticeSession":
				practiceMutation = true
				body, status = `{"expectedVersion":1,"expectedControllerEpoch":1}`, http.StatusServiceUnavailable
			case "revealPracticeSession", "ratePracticeSession", "undoPracticeSession":
				practiceMutation = true
				body = `{"expectedVersion":1,"controllerToken":"` + contractID + `","attemptId":"` + contractID + `"`
				if operation == "ratePracticeSession" {
					body += `,"rating":"GOOD"`
				}
				body, status = body+"}", http.StatusServiceUnavailable
			case "pausePracticeSession", "resumePracticeSession", "endPracticeSession", "closeResultsPracticeSession":
				practiceMutation = true
				body, status = `{"expectedVersion":1,"controllerToken":"`+contractID+`"}`, http.StatusServiceUnavailable
			case "getPracticeSummary":
				url += "?languageCode=ko-KR&direction=RECOGNITION"
				status = http.StatusServiceUnavailable
			case "previewPractice":
				body, status = `{"workflow":"CUSTOM","languageCode":"ko-KR","direction":"MIXED","size":"ALL"}`, http.StatusServiceUnavailable
			case "listTTSVoices":
				url += "?languageCode=ko-KR"
			case "createSeries":
				body, status = `{"languageCode":"ko-KR","title":"Book"}`, 503
			case "updateSeries":
				body, status = `{"expectedVersion":1,"title":"Book"}`, 503
			case "addSeriesItems":
				body, status = `{"expectedVersion":1,"itemIds":["`+contractID+`"]}`, 503
			case "reorderSeriesItems":
				body, status = `{"expectedVersion":1,"orderedItemIds":[]}`, 503
			case "setItemSeries":
				body, status = `{"expectedSeriesId":null,"expectedSourceVersion":null,"seriesId":null,"expectedDestinationVersion":null}`, 503
			case "listSeries", "listItems", "listVocabulary", "getVocabularyStats":
				url += "?languageCode=ko-KR"
				status = http.StatusServiceUnavailable
			case "lookupVocabulary":
				url += "?languageCode=ko-KR&word=example"
				status = http.StatusServiceUnavailable
			case "createVocabulary":
				body, status = `{"languageCode":"ko-KR","word":"example"}`, http.StatusServiceUnavailable
			case "previewVocabularyImport":
				body, status = `{"languageCode":"ko-KR","entries":[{"word":"example"}]}`, http.StatusServiceUnavailable
			case "confirmVocabularyImport":
				body, status = `{"languageCode":"ko-KR","reviewedCount":1,"rows":[{"rowId":0,"entry":{"word":"example"},"expectedAction":"CREATE"}],"topicIds":[],"appendToExisting":false}`, http.StatusServiceUnavailable
			case "patchVocabulary":
				body, status = `{"meaning":"Example"}`, http.StatusServiceUnavailable
			case "linkVocabularyReference":
				body, status = `{"itemId":"`+contractID+`"}`, http.StatusServiceUnavailable
			case "bulkVocabulary":
				body, status = `{"languageCode":"ko-KR","action":"delete","ids":["`+contractID+`"]}`, http.StatusServiceUnavailable
			case "getSeries", "getItem", "deleteItem", "deleteTopic", "generateDraftAudio", "getDraftGeneration",
				"getTTSPreview", "streamTTSPreview", "downloadTTSPreview", "getCoverImage", "openRevision", "getRevision",
				"getVocabulary", "deleteVocabulary", "getItemVocabulary", "syncItemVocabulary", "unlinkVocabularyReference",
				"retryVocabularyImportSync":
				status = http.StatusServiceUnavailable
			case "uploadCoverImage":
				body, status = "image bytes", http.StatusServiceUnavailable
			case "streamItemAudio", "downloadItemAudio", "streamRevisionAudio", "downloadRevisionAudio":
				url += "?audioAssetId=" + contractID
				status = http.StatusServiceUnavailable
			case "createTTSPreview":
				body, status = `{"languageCode":"zh-CN","sourceText":"你好。","voiceId":"zh-CN-mock","speakingRate":1}`, http.StatusServiceUnavailable
			case "createItem":
				body, status = `{"languageCode":"zh-CN"}`, http.StatusServiceUnavailable
			case "publishPreview":
				body, status = `{"languageCode":"zh-CN","title":"Title","sourceText":"你好。","previewGenerationId":"`+contractID+`"}`, http.StatusServiceUnavailable
			case "deleteSeries", "discardRevision":
				url += "?expectedVersion=1"
				status = http.StatusServiceUnavailable
			case "publishRevision":
				body, status = `{"expectedVersion":1,"expectedItemVersion":1}`, http.StatusServiceUnavailable
			case "publishDraft", "patchRevision", "generateRevisionAudio":
				body, status = `{"expectedVersion":1}`, http.StatusServiceUnavailable
			case "patchItem":
				body, status = `{"expectedVersion":1,"notes":"Example"}`, http.StatusServiceUnavailable
			case "setItemReadingStatus":
				body, status = `{"mode":"manual","readingStatus":"new"}`, http.StatusServiceUnavailable
			case "setSeriesFavorite", "setItemFavorite":
				body, status = `{"isFavorite":false}`, http.StatusServiceUnavailable
			case "createTopic", "patchTopic":
				body, status = `{"name":"Example"}`, http.StatusServiceUnavailable
			}
			req := httptest.NewRequest(route.Method, url, strings.NewReader(body))
			if practiceMutation || operation == "generateDraftAudio" || operation == "generateRevisionAudio" || operation == "createTTSPreview" || operation == "publishPreview" || operation == "confirmVocabularyImport" {
				req.Header.Set("Idempotency-Key", contractID)
			}
			if body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			if operation == "uploadCoverImage" {
				req.Header.Set("Content-Type", "image/png")
			}
			result := httptest.NewRecorder()
			healthy.ServeHTTP(result, req)
			requireContractResponse(t, req, contractRoute, result, status)

			switch operation {
			case "getSystemStatus":
				if !strings.Contains(result.Body.String(), `"schema":"current"`) {
					t.Fatal(result.Body.String())
				}
				result = httptest.NewRecorder()
				unavailable.ServeHTTP(result, req)
				requireContractResponse(t, req, contractRoute, result, http.StatusOK)
				if result.Header().Get("Cache-Control") != "no-store" ||
					strings.Contains(result.Body.String(), storageError.Error()) ||
					strings.Contains(result.Body.String(), "canary") ||
					!strings.Contains(result.Body.String(), `"available":false`) ||
					!strings.Contains(result.Body.String(), `"azureConfigured":true`) ||
					!strings.Contains(result.Body.String(), `"database":"unavailable"`) ||
					!strings.Contains(result.Body.String(), `"media":"writable"`) {
					t.Fatal(result.Body.String())
				}
			case "listTTSVoices":
				if !strings.Contains(result.Body.String(), "SunHi (mock)") || strings.Contains(result.Body.String(), "zh-CN") {
					t.Fatal("expected only a labeled Korean voice")
				}
				result = httptest.NewRecorder()
				unavailable.ServeHTTP(result, req)
				requireContractResponse(t, req, contractRoute, result, http.StatusServiceUnavailable)
				assertAPIError(t, result, 503, string(tts.Unavailable))
				for _, query := range []string{"", "?languageCode=ja-JP", "?languageCode=zh-CN&languageCode=ko-KR"} {
					bad := httptest.NewRequest(route.Method, "http://127.0.0.1"+route.Path+query, nil)
					result = httptest.NewRecorder()
					healthy.ServeHTTP(result, bad)
					requireContractResponse(t, bad, contractRoute, result, http.StatusBadRequest)
					assertAPIError(t, result, 400, string(tts.Invalid))
				}
			case "healthReady", "listLanguages", "listTopics":
				result = httptest.NewRecorder()
				unavailable.ServeHTTP(result, req)
				requireContractResponse(t, req, contractRoute, result, http.StatusServiceUnavailable)
				assertAPIError(t, result, 503, "SERVICE_UNAVAILABLE")
			}

			forbidden := httptest.NewRequest(route.Method, strings.Replace(url, "127.0.0.1", "invalid.example", 1), nil)
			result = httptest.NewRecorder()
			healthy.ServeHTTP(result, forbidden)
			requireContractResponse(t, forbidden, contractRoute, result, http.StatusForbidden)
			assertAPIError(t, result, 403, "FORBIDDEN")

			limit := MaxJSONBytes
			if operation == "previewVocabularyImport" || operation == "confirmVocabularyImport" {
				limit = importEnvelopeBytes
			}
			oversized := httptest.NewRequest(route.Method, req.URL.String(), strings.NewReader(strings.Repeat("x", limit+1)))
			oversized.Header.Set("Content-Type", "application/json")
			result = httptest.NewRecorder()
			healthy.ServeHTTP(result, oversized)
			requireContractResponse(t, oversized, contractRoute, result, http.StatusRequestEntityTooLarge)
			assertAPIError(t, result, 413, "PAYLOAD_TOO_LARGE")
		})
	}
	// Remove each M1 declaration here and its marker when registering the route.
	planned := map[string]string{
		"GET /api/v1/library":         "listLibrary",
		"POST /api/v1/import/library": "importLibrary",
	}
	for key, route := range operations {
		if route.Operation.Extensions["x-contract-only"] != true || planned[key] != route.Operation.OperationID {
			t.Errorf("unexpected unimplemented OpenAPI operation %s", key)
		}
		delete(planned, key)
	}
	for key := range planned {
		t.Errorf("missing Series contract %s", key)
	}
}

func requireContractResponse(t *testing.T, req *http.Request, route *routers.Route, result *httptest.ResponseRecorder, status int) {
	t.Helper()
	if result.Code != status {
		t.Fatalf("HTTP %d, expected %d, body %s", result.Code, status, result.Body)
	}
	input := &openapi3filter.ResponseValidationInput{
		RequestValidationInput: &openapi3filter.RequestValidationInput{Request: req, Route: route},
		Status:                 result.Code,
		Header:                 result.Header(),
		Options:                &openapi3filter.Options{IncludeResponseStatus: true},
	}
	if err := openapi3filter.ValidateResponse(t.Context(), input.SetBodyBytes(result.Body.Bytes())); err != nil {
		t.Fatal(err)
	}
	if result.Header().Get("X-Request-Id") == "" || (status != http.StatusNoContent && !strings.HasPrefix(result.Header().Get("Content-Type"), "application/json")) {
		t.Fatal("response lacks request ID or JSON content type")
	}
}

const contractID = "06dc9132-13d3-42da-a09c-000000000101"

type fixtureCatalog struct {
	languages []queries.ListEnabledLanguagesRow
	topics    []queries.ListTopicsRow
	err       error
}

func (f fixtureCatalog) ListEnabledLanguages(context.Context) ([]queries.ListEnabledLanguagesRow, error) {
	return f.languages, f.err
}

func (f fixtureCatalog) ListTopics(context.Context) ([]queries.ListTopicsRow, error) {
	return f.topics, f.err
}

func contractCatalog(t *testing.T) fixtureCatalog {
	t.Helper()
	var id1, id2 pgtype.UUID
	if err := id1.Scan("06dc9132-13d3-42da-a09c-000000000101"); err != nil {
		t.Fatal(err)
	}
	if err := id2.Scan("06dc9132-13d3-42da-a09c-000000000102"); err != nil {
		t.Fatal(err)
	}
	return fixtureCatalog{
		languages: []queries.ListEnabledLanguagesRow{
			{Code: "ko-KR", DisplayName: "Korean"}, {Code: "zh-CN", DisplayName: "Mandarin Chinese"},
		},
		topics: []queries.ListTopicsRow{
			{ID: id1, Name: "Custom Topic", LightBackground: "#ECE7FA", LightText: "#554095", DarkBackground: "#3E345C", DarkText: "#E4D8FF"},
			{ID: id2, Name: "History", SystemKey: pgtype.Text{String: "history", Valid: true}, LightBackground: "#FFF0DA", LightText: "#835921", DarkBackground: "#54422B", DarkText: "#F8DEB1"},
		},
	}
}
