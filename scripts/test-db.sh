#!/usr/bin/env bash
set -euo pipefail
root=$(git rev-parse --show-toplevel)
export MSYS_NO_PATHCONV=1
source_db=
restored_db=
test_network=
cleanup() {
    for container in "$source_db" "$restored_db"; do
        if [[ -n "$container" ]]; then docker rm -fv "$container" >/dev/null; fi
    done
    if [[ -n "$test_network" ]]; then docker network rm "$test_network" >/dev/null; fi
}
trap cleanup EXIT

fresh_postgres() {
    docker run -d "$@" -e POSTGRES_HOST_AUTH_METHOD=trust \
        -e POSTGRES_DB=taotale_test --mount type=volume,target=/var/lib/postgresql/data postgres:17.11
}

wait_postgres() {
    for ((attempt = 0; attempt < 60; attempt++)); do
        if docker exec "$1" pg_isready -h 127.0.0.1 -U postgres -d taotale_test >/dev/null; then
            return 0
        fi
        sleep 1
    done
    echo 'Disposable PostgreSQL did not start.' >&2
    return 1
}

test_network=$(docker network create "taotale-db-check-$$-$(date +%s)")
source_db=$(fresh_postgres --network "$test_network" --network-alias postgres)
wait_postgres "$source_db"
docker run --rm --network "$test_network" --tmpfs /fault-volume:rw,size=1m -e TAOTALE_TEST_FULL_MEDIA_ROOT=/fault-volume -v "$root/backend:/src:ro" -w /src \
    -e 'TAOTALE_TEST_DATABASE_URL=postgres://postgres@postgres/taotale_test?sslmode=disable' \
    golang:1.27.5 sh -ec 'go test -count=1 -v ./internal/persistence -run "^Test(PostgresMigrateAndSeed|PracticeMigrationPostgres|SeriesMigrationPostgres)$"
                          go test -count=1 -v ./internal/httpapi -run "^TestSeries.*Postgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestLibraryPostgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestCover(Postgres|UploadFullDisk)$"
                          go test -count=1 -v ./internal/httpapi -run "^TestGenerationPostgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestVocabulary(Postgres|ScalePostgres)$"
                          go test -count=1 -v ./internal/httpapi -run "^TestVocabularyImportPreviewPostgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestVocabularyImportConfirmPostgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestVocabularyImportSyncPostgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestPracticeSelection(Scale)?Postgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestPractice(Lifecycle|AdmissionRace|AdmissionRollback)Postgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestPracticeReview.*Postgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestPracticeUndo.*Postgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestPractice(Vocabulary|Results|Statistics).*Postgres$"
                          apt-get update -qq
                          DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends ffmpeg >/dev/null
                          go test -count=1 -v ./internal/httpapi -run "^TestPreviewAudioPostgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestWorkingRevisionPostgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestVocabularyMatchingPostgres$"
                          go test -count=1 -v ./internal/generation -run "^Test(Worker|MediaMaintenance)Postgres$"
                          go test -count=1 -v ./internal/httpapi -run "^TestLibraryImportPostgres$"'

docker exec -i "$source_db" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d taotale_test \
    < "$root/testdata/q2/vocabulary-baseline.sql"
docker exec -i "$source_db" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d taotale_test \
    < "$root/testdata/q2/practice-schema.sql"
docker exec -i "$source_db" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d taotale_test \
    < "$root/testdata/q2/library-series.sql"

restored_db=$(fresh_postgres --network none)
wait_postgres "$restored_db"
docker exec "$source_db" pg_dump -U postgres -d taotale_test -Fc |
    docker exec -i "$restored_db" pg_restore -U postgres -d taotale_test --exit-on-error

snapshot() {
    docker exec -i "$1" psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d taotale_test < "$root/scripts/backup-snapshot.sql" | sha256sum
}
original=$(snapshot "$source_db")
restored=$(snapshot "$restored_db")
[[ "$original" == "$restored" ]]
echo 'Restored catalog, items, working revisions, vocabulary, topic associations, audio generations, assets, receipts and migration history match the source database.'
