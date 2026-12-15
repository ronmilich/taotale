# M08 FSRS-6 feasibility and parity

**The Go adapter passed the FSRS-6 numerical gate.** M08 was tested against source revision `aba0cae6b8a3d43ee22c7519dd3c70a88a86ad52` with Go 1.27.4 and Python 3.13.5 on Windows amd64. The adapter accepts one direction’s prior memory, a rating and the server’s effective instant. The caller owns direction selection, retry queues, Undo, and committing the resulting checkpoint. [Adapter](../../../backend/internal/practice/scheduler/scheduler.go) · [AT-06 and related requirements](../specifications/15-taotale-q2-vocabulary-practice-final-specification.md#5-fsrs-adapter-and-time-policy-vp-0709-14-15)

## Dependency and independent references

- Pinned `github.com/open-spaced-repetition/go-fsrs/v4 v4.0.0`, tag commit `61159b9b3891b1279b63206afef4086d7ef92992`. Its module declares Go 1.26 and uses the Go standard library. The upstream MIT license permits use and redistribution with its copyright and permission notice. The repository retains the checksum in `backend/go.sum`. [Tagged source](https://github.com/open-spaced-repetition/go-fsrs/tree/v4.0.0) · [License](https://github.com/open-spaced-repetition/go-fsrs/blob/v4.0.0/LICENSE)
- Generated the expected stability and difficulty from the upstream Rust binding with 21 FSRS-6 coefficients. Py-FSRS independently supplied its published coefficients, recall estimates, whole-day intervals and UTC due times, using retention 0.90, empty learning and relearning steps, and fuzz disabled. Fixture regeneration requires both reference packages. The Go test reads the checked-in JSON offline. [Rust binding 0.9.3](https://pypi.org/project/fsrs-rs-python/0.9.3/) · [Py-FSRS 6.3.4](https://pypi.org/project/fsrs/6.3.4/) · [Generator](../../../backend/internal/practice/scheduler/testdata/generate.py)
- Two implementation differences matter for reproducing results. Py-FSRS 6.3.0 allowed a same-day Hard to reduce stability under circumstances where the maintained 6.3.4 and Rust implementations preserve it. The fixture uses 6.3.4. Rust and Go bound stability at 36,500 days. Py-FSRS bounds the scheduled interval there and can retain a larger internal stability. The saturation fixture takes memory from Rust and due time from Python. [Rust FSRS-6 memory rules](https://github.com/open-spaced-repetition/fsrs-rs/blob/main/src/model_v6.rs) · [Pinned Go arithmetic](https://github.com/open-spaced-repetition/go-fsrs/blob/v4.0.0/arithmetic.go)

## Numerical results and replay

Nine histories comprising 19 ratings passed. All 21 weights matched exactly. Stability and difficulty matched the Rust single-precision outputs within relative tolerance `2e-5`. Pre-review recall estimates matched Python within absolute tolerance `1e-12`. All intervals and due instants matched exactly. The tests repeat each rating from its original checkpoint and serialize and restore the updated state before the following rating. [Reference vectors](../../../backend/internal/practice/scheduler/testdata/fsrs6.json) · [Tests](../../../backend/internal/practice/scheduler/scheduler_test.go)

| Vector | Observed result |
| --- | --- |
| First Again, Hard, Good and Easy | Future intervals of 1, 1, 2 and 8 days respectively. A first Again also creates direction-specific memory. |
| Early review and same-session repetitions | Good one day into an eight-day interval increased stability from 8.2956 to about 13.485. Again five minutes later reduced it to about 4.03446. Hard at the same instant used the short-term rule and updated difficulty. |
| Elapsed-day boundary | A gap one microsecond short of 24 hours used the short-term rule. Exactly 24 hours used the elapsed-day update. The suite also exercised a rating exactly at the scheduled due instant and ratings after 30 and 90 days. |
| Bounds and rounding | A 2.5-day interval rounded to two days. The stability-floor vector scheduled one day. The saturation vector scheduled 36,500 days. |
| Invalid input and replay | Nonfinite or out-of-range memory, invalid ratings, incompatible versions, inconsistent due dates and unrepresentable instants returned errors. An earlier effective instant returned a distinguishable clock-rollback error. A fixed v1 checkpoint matched the result from a fresh first rating. |

The adapter uses the library’s memory-only `NextState` and `ForgettingCurve` methods. They expose the short-term equations without invoking a card queue. The adapter rounds the model interval to nearest whole day, ties to even, and bounds it to 1–36,500. Due time is the effective rating instant plus that many 24-hour periods. Every checkpoint records algorithm `FSRS-6`, parameter set `fsrs-6-published-defaults-21-v1`, policy `taotale-fsrs6-v1`, stability, difficulty, last effective review, interval and due instant. Future incompatible changes require a versioned reader or migration. On corrected re-rating, the caller supplies the restored prior state and the original effective instant.

## Calendar policy for AT-08 and AT-19

Practice uses one explicitly selected installation IANA timezone. Pass its name when constructing the calendar, for example `Asia/Jerusalem` or `UTC`. The API rejects an empty name, the host-dependent `Local` setting and unknown zones. Each effective introduction records the local date and the zone that produced it. Admission uses the stored calendar date for the owner and language. A zone change applies prospectively. Existing entries for the resulting local date still count, even if recorded using a different zone. Historical events and an undone attempt retain their original day basis. [Calendar](../../../backend/internal/practice/scheduler/calendar.go)

The local date rolls over at the first instant of the new local day. Spring-forward and fall-back fixtures cover 23- and 25-hour dates in New York and a zone change to UTC. FSRS uses complete elapsed 24-hour periods from UTC instants. Rating instants are truncated to the microsecond precision of PostgreSQL. Due dates remain absolute instants across DST. Delayed-recall reporting will compare the actual elapsed duration against 24 hours and the original due instant against the review instant. Daily allowance queries, event storage and metric aggregation belong to later milestones.

## Reproduction

From `backend`, the following checks passed. The first parity run used a temporary Go module file with the candidate tag. The backend dependency pin followed that successful run.

```sh
go test -count=1 -v ./internal/practice/scheduler
go test -count=1 ./...
go vet ./...
go mod verify
```

To regenerate the expected values, run the following in a disposable Python environment from the repository root. The generator checks both package versions. Its LF-encoded JSON output has SHA-256 `604d153269ab367959e3f542f0ca769b8c97271b6ad42b60863ae69719d20c88` on the reference host.

```sh
python -m pip install fsrs==6.3.4 fsrs-rs-python==0.9.3 typing-extensions==4.16.0
python backend/internal/practice/scheduler/testdata/generate.py
```

The independent M08 review checked the tagged dependency and license, regenerated the fixture with the pinned references, and reproduced the SHA-256 above. The reviewer ran the scheduler tests uncached with 92.5% statement coverage and reported no blocking findings. Human scheduling-behavior sign-off remains pending under the Q2 workplan.
