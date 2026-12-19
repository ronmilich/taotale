package httpapi

import (
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"

	"taotale/backend/internal/persistence"
)

func TestSeriesBrowsePostgres(t *testing.T) {
	pool, _ := libraryTestDatabase(t)
	ctx := t.Context()
	call := seriesAPI(t, &persistence.Library{Pool: pool})
	base := "/library?languageCode=zh-CN"
	for _, suffix := range []string{"&type=book", "&type=all&type=series", "&readingStatus=draft", "&difficulty=all",
		"&q=" + strings.Repeat("字", 121), "&status=invalid", "&pageSize=51", "&topics=bad", "&page=0", "&languageCode=ko-KR", "&standaloneOnly=true"} {
		call("GET", base+suffix, "", 400)
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	prefix := fixtureUUID()
	topic := func(letter string) string {
		return call("POST", "/topics", `{"name":"`+prefix+letter+`"}`, 201)["id"].(string)
	}
	a, b, c := topic("A"), topic("B"), topic("C")
	defer func() {
		exec("DELETE FROM library_items WHERE title LIKE $1", prefix+"%")
		exec("DELETE FROM library_series WHERE title LIKE $1", prefix+"%")
		exec("DELETE FROM topics WHERE name LIKE $1", prefix+"%")
	}()
	book := call("POST", "/series", fmt.Sprintf(`{"title":"%s Book","languageCode":"zh-CN","topicIds":[%q,%q]}`, prefix, a, b), 201)["id"].(string)
	empty := fixtureUUID()
	exec(`INSERT INTO library_series (id,user_id,language_code,title,created_at)
	SELECT $1,id,'zh-CN',$2,'2100-01-01' FROM users WHERE singleton`, empty, prefix+" Tie")
	// Deliberately use the same UUID and creation time in both namespaces.
	exec(`INSERT INTO library_items(id,user_id,language_code,title,created_at)
	SELECT id,user_id,language_code,title,created_at FROM library_series WHERE id=$1`, empty)
	exec(`INSERT INTO library_items (user_id,language_code,title,series_id,series_position,difficulty,published_at,reading_status,is_favorite,created_at)
	SELECT user_id,language_code,$2::text || (ARRAY[' A%_',' B',' C',' D'])[n],id,n,
	(ARRAY['advanced','beginner',NULL,NULL])[n],CASE WHEN n>1 THEN now() END,
	(ARRAY[NULL,'completed','new','new'])[n],n=2,'2099-01-01'
	FROM library_series CROSS JOIN generate_series(1,4) n WHERE id=$1`, book, prefix)
	exec(`INSERT INTO item_topics(user_id,item_id,topic_id) SELECT user_id,id,$2 FROM library_items WHERE series_id=$1 AND series_position=2`, book, c)
	exec(`INSERT INTO library_items(user_id,language_code,title) SELECT id,'ko-KR',$1 FROM users WHERE singleton`, prefix+" Book")
	get := func(suffix string) map[string]any {
		t.Helper()
		return call("GET", base+suffix, "", 200)
	}
	for _, suffix := range []string{"", "&type=all&status=all&readingStatus=all&favoritesOnly=false&sort=newest"} {
		rows := get(suffix)["entries"].([]any)
		if len(rows) < 3 || rows[0].(map[string]any)["kind"] != "item" || rows[1].(map[string]any)["kind"] != "series" {
			t.Fatal(rows)
		}
		for _, raw := range rows {
			row := raw.(map[string]any)
			if row["kind"] == "item" && row["item"].(map[string]any)["series"] != nil {
				t.Fatal(row)
			}
		}
	}
	check := func(suffix string, want ...string) []any {
		t.Helper()
		page := get("&q=" + prefix + suffix)
		rows := page["entries"].([]any)
		var titles []string
		for _, raw := range rows {
			entry := raw.(map[string]any)
			kind := entry["kind"].(string)
			record := entry[kind].(map[string]any)
			titles = append(titles, kind+strings.TrimPrefix(record["title"].(string), prefix))
		}
		slices.Sort(titles)
		if !slices.Equal(titles, want) || page["total"] != float64(len(want)) {
			t.Fatalf("%s got %v, want %v", suffix, page, want)
		}
		return rows
	}
	check("&type=items", "item A%_", "item B", "item C", "item D", "item Tie")
	check("&type=series", "series Book", "series Tie")
	check("+A%25%5F", "item A%_")
	check("&difficulty=intermediate")
	check("&difficulty=unspecified", "item C", "item D", "item Tie", "series Tie")
	check("&status=draft", "item A%_", "item Tie", "series Book")
	check("&status=published&difficulty=advanced", "series Book")
	check("&readingStatus=new", "item C", "item D")
	check("&readingStatus=completed", "item B")
	check("&readingStatus=in_progress", "series Book")
	check("&topics="+a+","+c, "item B", "series Book")
	check("&topics=" + b + "&favoritesOnly=true")
	member := check("&favoritesOnly=true", "item B")[0].(map[string]any)["item"].(map[string]any)
	if member["series"].(map[string]any)["position"] != float64(2) || member["durationMs"] != nil || member["sourceText"] != nil {
		t.Fatal(member)
	}
	call("PUT", "/series/"+book+"/favorite", `{"isFavorite":true}`, 200)
	check("&favoritesOnly=true", "item B", "series Book")
	summary := check("+bOOk", "series Book")[0].(map[string]any)["series"].(map[string]any)
	detail := call("GET", "/series/"+book, "", 200)
	if !reflect.DeepEqual(detail["series"], summary) || summary["itemCount"] != float64(4) ||
		summary["durationIncomplete"] != true || summary["completionPercentage"] != 100.0/3 ||
		summary["suggestedItemId"] != detail["chapters"].([]any)[2].(map[string]any)["itemId"] {
		t.Fatal(summary)
	}
	for _, sort := range []string{"newest", "oldest", "title_asc", "title_desc"} {
		for i, kind := range []string{"item", "series", ""} {
			p := get(fmt.Sprintf("&q=%s+Tie&pageSize=1&sort=%s&page=%d", prefix, sort, i+1))
			r := p["entries"].([]any)
			if p["total"] != float64(2) || (kind == "" && len(r) != 0) || (kind != "" && (len(r) != 1 || r[0].(map[string]any)["kind"] != kind)) {
				t.Fatal(p)
			}
		}
	}
}
