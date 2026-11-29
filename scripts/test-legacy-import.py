"""Exercise exception mapping and repeat import using a synthetic legacy database."""

import json
from pathlib import Path
import runpy
import subprocess
import sys
import tarfile
import tempfile


IMPORTER = Path(__file__).with_name("import-legacy.py")
tools = runpy.run_path(str(IMPORTER))
ITEM = "00000000-0000-4000-8000-000000000002"
FIXTURE = b"""
CREATE TABLE _prisma_migrations (id text PRIMARY KEY);
ALTER TYPE "Difficulty" ADD VALUE 'NATIVE';
INSERT INTO users (id, email, updated_at)
VALUES ('00000000-0000-4000-8000-000000000001','fixture@example.invalid',now());
INSERT INTO library_items (id,user_id,text,difficulty,updated_at)
SELECT '00000000-0000-4000-8000-000000000002', id, E'  a\\r\\nb  ', 'NATIVE', now() FROM users;
INSERT INTO vocabulary_items (id,user_id,word,normalized_word,pinyin,is_acquired,source_item_id,updated_at)
SELECT '00000000-0000-4000-8000-000000000003',user_id,'word','word','reading',true,id,now() FROM library_items;
INSERT INTO vocabulary_references (vocabulary_item_id,library_item_id,manual_linked,auto_linked)
SELECT id,source_item_id,false,true FROM vocabulary_items;
"""


def invoke(backup, *options, expect=0):
    result = subprocess.run([sys.executable, str(IMPORTER), str(backup), *map(str, options)], capture_output=True)
    if result.returncode != expect:
        raise RuntimeError(f"Unexpected importer exit {result.returncode}: {result.stderr.decode()}")
    return result.stdout.decode()


def check(legacy, root):
    backup = root / "input"
    backup.mkdir()
    with tools["postgres"]() as db:
        for migration in sorted((legacy / "backend/prisma/migrations").glob("*/migration.sql")):
            tools["psql"](db, migration.read_bytes())
        tools["psql"](db, FIXTURE)
        counts = tools["counts"](db, "public")
        with (backup / "database.dump").open("wb") as stream:
            tools["docker"]("exec", db, "pg_dump", "-U", "taotale", "-d", tools["DB"], "-Fc", stdout=stream)
    with tarfile.open(backup / "media.tgz", "w:gz"):
        pass
    verified = {"verifiedAt": "2026-01-01T00:00:00Z", "perTable": {k: {"rows": v} for k, v in counts.items()},
                "archives": {name: tools["sha"](backup / name) for name in ("database.dump", "media.tgz")}}
    (backup / "verification.json").write_text(json.dumps(verified), encoding="utf-8")
    rejected = json.loads(invoke(backup, expect=1))
    assert rejected["unsupportedDifficulties"] == [{"id": ITEM, "original": "NATIVE"}]
    mapping = root / "mapping.json"
    mapping.write_text(json.dumps({ITEM: None}), encoding="utf-8")
    options = ["--difficulty-map", mapping]
    report = json.loads(invoke(backup, *options))
    output = root / "converted"
    invoke(backup, *options, "--output", output, "--approve", "incorrect", expect=1)
    assert not output.exists()
    apply = [*options, "--output", output, "--approve", report["approval"]]
    invoke(backup, *apply)
    before = {p.name: tools["sha"](p) for p in output.iterdir()}
    assert "Verified existing" in invoke(backup, *apply)
    assert before == {p.name: tools["sha"](p) for p in output.iterdir()}
    with tools["postgres"]() as db:
        with (output / "database.dump").open("rb") as dump:
            tools["docker"]("exec", "-i", db, "pg_restore", "-U", "taotale", "-d", tools["DB"],
                            "--single-transaction", "--no-owner", "--no-acl", stdin=dump)
        restored = tools["psql"](db, b"""SELECT i.source_text = E'  a\\r\\nb  ' AND i.difficulty IS NULL
            AND NOT i.is_favorite AND i.language_code = 'zh-CN' AND v.reading = 'reading'
            AND v.reading_system = 'pinyin' AND v.status = 'ACQUIRED' AND r.manual_linked AND r.auto_linked
            FROM library_items i JOIN vocabulary_entries v ON v.source_item_id = i.id
            JOIN vocabulary_references r ON r.vocabulary_entry_id=v.id AND r.library_item_id=i.id;""")
        assert restored.strip() == b"t"
    print("Verified exception review, explicit null mapping, exact source bytes, provenance and repeat import.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python scripts/test-legacy-import.py PATH_TO_PINNED_MANDARIN_READER")
    with tempfile.TemporaryDirectory() as scratch:
        check(Path(sys.argv[1]).resolve(strict=True), Path(scratch))
