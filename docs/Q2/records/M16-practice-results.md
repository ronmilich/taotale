# M16 Practice results and statistics

## Session results

Read `GET /api/v1/practice/sessions/{sessionId}/results` after completion or early end. The [response](../../../backend/api/openapi.yaml) includes counts over the entire selection, the current Undo target and five difficult cards by default. Supply `limit` from 1 to 100 and follow `nextCursor` until null. A version change invalidates previous cursors. Start again at the first page after a conflict. Active and paused sessions return `INVALID_SESSION_STATE`.

The [results query](../../../backend/db/queries/practice_results.sql) uses effective ratings and the saved selection snapshot. It ranks unresolved cards, recovered cards and initially Hard cards in that order. Ties use descending Again count, descending Hard count, historical vocabulary UUID and direction. The page limit applies before fetching display content.

[Recall calculations](../../../backend/internal/practice/statistics.go) count Hard, Good and Easy as successes. The denominator for initial success, failure, distribution and final success is the number of effectively rated initial cards. Recovery uses initial failures. A successful retry ends repetition for that card, so final successes equal first successes plus recoveries. Empty samples return a nil percentage for N/A. Untested initial cards exclude separately reported initial exclusions. Retry exclusions never reduce the rated initial count.

## Longitudinal reporting

The [PracticeStatistics service](../../../backend/internal/persistence/practice_results.go) accepts a language, direction or Mixed, inclusive start, exclusive end and workload instant. It reads one consistent snapshot. Historical reviews use the original review time in all session states. Daily activity and introduction counts use recorded local dates. Completed and early-ended sessions count once by end time, including zero-rating sessions. A direction-specific outcome includes a session when its selection contains that direction.

Only initial attempts enter recall cohorts. Delayed recall requires a prior review, at least 24 elapsed hours and a prior due instant at or before review. Early and short-interval samples can overlap. A recovery requires both the initial failure and successful retry in the reporting window. Retries independently contribute to workload in their own period. Combined percentages use summed numerators and denominators.

Each historical card retains direction-specific failures, distribution, recovery and cohort counts. Live coverage includes only currently usable directions. Overdue is the strictly past subset of due. Never-rated Acquired directions remain available to Custom. The Daily allowance spans directions and workflows. Dashboard and results screens remain outside this milestone.

## Verification

- On disposable PostgreSQL 18.4, `go test -count=3 ./internal/httpapi -run '^TestPractice.*Postgres$'` passed all 27 standard tests three times. [Results and statistics fixtures](../../../backend/internal/httpapi/practice_results_integration_test.go) cover AT-17–19, including exact time boundaries, mixed directions, zero and partial sessions, corrections, deletion and weighted recall.
- On Linux with PostgreSQL 17.11 and FFmpeg, all 27 standard Practice tests and six Vocabulary tests passed, including preview, confirmation, sync, matching and scale. The native Windows matching run had reported `STORAGE_PERMISSION_DENIED` during audio generation. The other five Vocabulary tests passed on Windows.
- `go vet ./...`, `go test -count=1 ./...` with FFmpeg on PATH, `sqlc vet`, `sqlc diff`, `pnpm api:check`, `pnpm typecheck` and all 11 frontend tests passed.

## Results at scale

Set `TAOTALE_TEST_PRACTICE_MILLION=1` and point `TAOTALE_TEST_DATABASE_URL` at a disposable `taotale_test` with database creation privileges. From `backend`, run `go test -count=1 -v ./internal/httpapi -run '^TestPracticeResultsScalePostgres$' -timeout 15m`. The [opt-in test](../../../backend/internal/httpapi/practice_results_scale_test.go) creates and drops a private database.

The [synthetic dataset](../../../backend/internal/httpapi/testdata/practice-results-scale.sql) contains 10,000 Mandarin entries, 20,000 live directions and 50 unrestricted Mixed Custom sessions. Each session rates every direction Hard once, giving one million effective events, 20,000 introductions and 980,000 scheduled delayed reviews. All 20,000 difficult cards were retrieved in 200 consecutive 100-card pages, in order with no duplicates.

On Windows 10 build 19045, Ryzen 7 2700X, 16 logical CPUs, 16 GiB RAM and local PostgreSQL 18.4, the service measured 189 ms p50 and 264 ms p95 per page. The first run measured 338 ms and 429 ms. Adding the session predicate to the ranking join changed the query plan from scanning one million session cards to a bitmap index scan scoped to the selected session. Measurements include Go and local database work immediately after loading and analyzing the fixture. Caches were not cleared and other tests ran concurrently. Browser interaction targets and full release benchmarking belong to M20.

The final Linux container run with PostgreSQL 17.11 passed the same 200-page check at 138 ms p50 and 154 ms p95. One full statistics read took 3.62 seconds and returned all 50 session outcomes, 50 activity days, 20,000 direction histories and the expected cohort totals.
