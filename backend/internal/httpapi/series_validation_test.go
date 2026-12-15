package httpapi

import (
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"

	"taotale/backend/internal/tts"
)

func TestSeriesValidation(t *testing.T) {
	api := Router(HealthChecks{}, slog.New(slog.DiscardHandler), "", nil, nil, tts.Mock{}, nil)
	series := "/series/" + contractID
	item := "/items/" + contractID
	for _, tc := range []struct{ method, path, body string }{
		{"POST", "/series", `{"languageCode":"zh-CN","title":"   "}`},
		{"POST", "/series", `{"languageCode":"ko-KR","title":"` + strings.Repeat("語", 121) + `"}`},
		{"POST", "/series", `{"languageCode":"ko-KR","title":"A","topicIds":null}`},
		{"POST", "/series", `{"languageCode":"ko-KR","title":"A","isFavorite":true}`},
		{"PATCH", series, `{"expectedVersion":1,"languageCode":"ko-KR"}`},
		{"PATCH", series, `{"expectedVersion":1}`},
		{"PATCH", series, `{"expectedVersion":1,"title":null}`},
		{"PUT", series + "/favorite", `{"isFavorite":null}`},
		{"POST", series + "/items", `{"expectedVersion":1,"itemIds":[]}`},
		{"PUT", series + "/order", `{"expectedVersion":1,"orderedItemIds":null}`},
		{"PUT", series + "/order", `{"expectedVersion":1,"orderedItemIds":[]}{}`},
		{"PUT", series + "/order", `{"expectedVersion":1,"orderedItemIds":[],"expectedVersion":2}`},
		{"DELETE", series, ""},
		{"DELETE", item + "?expectedSeriesVersion=1", ""},
		{"POST", "/items", `{"languageCode":"zh-CN","seriesId":null}`},
		{"PATCH", item, `{"expectedVersion":1,"seriesId":"` + contractID + `"}`},
		{"PUT", item + "/series", `{"seriesId":null,"expectedDestinationVersion":null}`},
		{"PUT", item + "/series", `{"seriesId":null,"expectedDestinationVersion":1,"expectedSeriesId":null,"expectedSourceVersion":null}`},
	} {
		req := httptest.NewRequest(tc.method, "http://localhost/api/v1"+tc.path, strings.NewReader(tc.body))
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		api.ServeHTTP(res, req)
		if res.Code != 400 {
			t.Errorf("%s %s %s returned %d", tc.method, tc.path, tc.body, res.Code)
		}
	}
}
