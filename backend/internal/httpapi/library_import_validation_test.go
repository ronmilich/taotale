package httpapi

import (
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"

	"taotale/backend/internal/tts"
)

func TestLibraryImportOptionalLists(t *testing.T) {
	const items = `"items":[{"languageCode":"zh-CN","title":"A","text":"A"}]`
	const series = `"series":[{"languageCode":"ko-KR","title":"Book","items":[{"title":"C","text":"C"}]}]`
	for _, tc := range []struct {
		body          string
		items, series int
	}{
		{`{}`, 0, 0},
		{`{"items":null,"series":null}`, 0, 0},
		{`{` + items + `}`, 1, 0},
		{`{` + items + `,"series":null}`, 1, 0},
		{`{` + series + `}`, 0, 1},
		{`{"items":null,` + series + `}`, 0, 1},
	} {
		batch, issue := decodeLibraryImport([]byte(tc.body))
		if issue != nil || len(batch.Items) != tc.items || len(batch.Series) != tc.series {
			t.Errorf("%s: got %d items, %d series, issue %+v", tc.body, len(batch.Items), len(batch.Series), issue)
		}
	}
}

func TestLibraryImportValidation(t *testing.T) {
	item := func(fields string) string {
		return `{"items":[{"languageCode":"zh-CN","title":"A","text":"A",` + fields + `}],"series":[]}`
	}
	chapter := func(fields string) string {
		return `{"items":[],"series":[{"languageCode":"ko-KR","title":"Book","items":[{"title":"C","text":"C",` + fields + `}]}]}`
	}
	for _, tc := range []struct{ body, path string }{
		{`[]`, "$"}, {`null`, "$"}, {`{"items":{}}`, "items"}, {`{"series":false}`, "series"},
		{`{"series":[{"title":"Book","languageCode":"ko-KR","items":null}]}`, "series[0].items"},
		{`{"items":[],"items":[],"series":[]}`, ""}, {`{"Items":[],"series":[]}`, "Items"},
		{`{"items":[],"series":[],"version":1}`, "version"}, {`{"items":[],"series":[]}[]`, ""},
		{`{"items":[{}],"series":[]}`, "items[0].languageCode"},
		{`{"items":[],"series":[{"title":"Book","languageCode":"ko-KR"}]}`, "series[0].items"},
		{`{"items":[],"series":[{"title":"Book","languageCode":"ko-KR","items":[],"notes":null}]}`, "series[0].notes"},
		{item(`"seriesId":null`), "items[0].seriesId"}, {item(`"Title":"A"`), "items[0].Title"},
		{item(`"title":"B"`), ""}, {item(`"status":"published"`), "items[0].status"},
		{item(`"notes":"\ud800"`), ""}, {item(`"topics":["\udfff"]`), ""}, {item(`"notes":"` + "\xff" + `"`), ""},
		{item(`"notes":"\u0000"`), "items[0].notes"}, {item(`"topics":["  "]`), "items[0].topics[0]"},
		{item(`"topics":[null]`), "items[0].topics[0]"}, {item(`"topics":null`), "items[0].topics"},
		{item(`"topics":["` + strings.Repeat("字", 41) + `"]`), "items[0].topics[0]"},
		{item(`"topics":["1","2","3","4","5","6","7","8","9","0","11"]`), "items[0].topics"},
		{item(`"isFavorite":null`), "items[0].isFavorite"}, {item(`"isFavorite":"true"`), "items[0].isFavorite"},
		{item(`"notes":"` + strings.Repeat("😀", 5001) + `"`), "items[0].notes"},
		{item(`"description":"` + strings.Repeat("😀", 1001) + `"`), "items[0].description"},
		{chapter(`"difficulty":"expert"`), "series[0].items[0].difficulty"},
		{chapter(`"languageCode":"zh-CN"`), "series[0].items[0].languageCode"},
		{chapter(`"languageCode":null`), "series[0].items[0].languageCode"},
		{chapter(`"position":2`), "series[0].items[0].position"},
	} {
		if _, issue := decodeLibraryImport([]byte(tc.body)); issue == nil || tc.path != "" && issue.Path != tc.path {
			t.Errorf("%.120s: got %+v, want error at %s", tc.body, issue, tc.path)
		}
	}
	good := item(`"topics":["1","2","3","4","5","6","7","8","9","0"," 1 "],"difficulty":null,"notes":null,"description":null`)
	good = strings.Replace(good, `"title":"A"`, `"title":"`+strings.Repeat("𠀀", 120)+`"`, 1)
	good = strings.Replace(good, `"text":"A"`, `"text":"`+strings.Repeat("𠀀", 750)+`"`, 1)
	if batch, issue := decodeLibraryImport([]byte(good)); issue != nil || len(batch.Topics) != 10 {
		t.Fatal(issue)
	}
	for _, bad := range []string{strings.Replace(good, "zh-CN", "ja-JP", 1), strings.Replace(good, `"text":"`, `"text":"a`, 1), strings.Replace(good, `"title":"`, `"title":"a`, 1), strings.Replace(good, strings.Repeat("𠀀", 750), "　", 1), strings.Replace(good, strings.Repeat("𠀀", 120), " ", 1)} {
		if _, issue := decodeLibraryImport([]byte(bad)); issue == nil {
			t.Errorf("invalid language, blank or oversized field accepted")
		}
	}
}

func TestLibraryImportLimit(t *testing.T) {
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, nil)
	body := `{"items":[],"series":[]}`
	body += strings.Repeat(" ", libraryImportBytes-len(body))
	for _, chunked := range []bool{false, true} {
		for _, extra := range []string{"", " "} {
			req := importRequest(fixtureUUID(), body+extra)
			if chunked {
				req.ContentLength = -1
			}
			res := httptest.NewRecorder()
			api.ServeHTTP(res, req)
			if extra == "" {
				assertAPIError(t, res, 503, "SERVICE_UNAVAILABLE")
			} else {
				assertAPIError(t, res, 413, "PAYLOAD_TOO_LARGE")
			}
		}
	}
	for _, key := range []string{"", "bad", fixtureUUID()} {
		req := importRequest(key, body)
		if len(key) == 36 {
			req.Header.Add("Idempotency-Key", key)
		}
		res := httptest.NewRecorder()
		api.ServeHTTP(res, req)
		assertAPIError(t, res, 400, "VALIDATION_ERROR")
	}
}
