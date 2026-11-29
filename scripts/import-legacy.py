"""Convert a verified TAO-01 backup into a TAO-44 paired backup using disposable PostgreSQL."""

import argparse
import csv
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import time
from contextlib import contextmanager


ROOT = Path(__file__).resolve().parents[1]
DB = "taotale_legacy_import"
BACKUP_FILES = ("database.dump", "media.tar.gz", "media.sha256")
LEGACY_TABLES = {"_prisma_migrations", "users", "topic_tags", "item_tags", "audio_assets",
                 "audio_generations", "library_items", "media_images", "working_revisions",
                 "idempotency_records", "vocabulary_items", "vocabulary_tags", "vocabulary_references"}
ISOLATE = b"""
CREATE SCHEMA legacy;
SELECT format('ALTER TABLE public.%I SET SCHEMA legacy', tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\\gexec
SELECT format('ALTER TYPE public.%I SET SCHEMA legacy', typname)
FROM pg_type WHERE typnamespace='public'::regnamespace AND typtype='e'
\\gexec
"""


def docker(*args, **kwargs):
    return subprocess.run(["docker", *args], check=True, **kwargs)


def sha(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fingerprint(value):
    data = json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(data.encode("utf-8")).hexdigest()


def check_archives(backup, verification):
    for name in ("database.dump", "media.tgz"):
        if sha(backup / name) != verification["archives"][name]:
            raise ValueError(f"TAO-01 archive checksum mismatch for {name}")


@contextmanager
def postgres():
    container = docker("run", "-d", "--rm", "--network", "none",
                       "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "-e", "POSTGRES_USER=taotale",
                       "-e", f"POSTGRES_DB={DB}", "postgres:17.11",
                       stdout=subprocess.PIPE).stdout.decode().strip()
    try:
        for _ in range(100):
            ready = subprocess.run(["docker", "exec", container, "pg_isready", "-h", "127.0.0.1",
                                    "-U", "taotale", "-d", DB], stdout=subprocess.DEVNULL)
            if ready.returncode == 0:
                break
            time.sleep(0.3)
        else:
            raise RuntimeError("Disposable PostgreSQL did not start")
        yield container
    finally:
        docker("stop", container, stdout=subprocess.DEVNULL)


def psql(container, sql):
    return docker("exec", "-i", container, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                  "-U", "taotale", "-d", DB, input=sql, stdout=subprocess.PIPE).stdout


def counts(container, schema):
    # Both the schema and table identifiers come from PostgreSQL's catalog.
    script = f"""SELECT format('SELECT json_build_object(%L, count(*)) FROM %I.%I',
        tablename, schemaname, tablename) FROM pg_tables WHERE schemaname='{schema}' ORDER BY tablename
        \\gexec
    """
    result = {}
    for line in psql(container, script.encode()).splitlines():
        result.update(json.loads(line))
    return result


def protect(path):
    if os.name == "nt":
        user = subprocess.check_output(["whoami", "/user", "/fo", "csv", "/nh"]).decode(errors="replace")
        sid = next(csv.reader([user.strip()]))[1]
        subprocess.run(["icacls", str(path), "/inheritance:r", "/grant:r",
                        f"*{sid}:(OI)(CI)F", "*S-1-5-18:(OI)(CI)F"], check=True, stdout=subprocess.DEVNULL)
    else:
        path.chmod(0o700)


def write_media(archive, dest, expected):
    # Copy only validated regular files. Supply runtime ownership and permissions
    # instead of inheriting Windows or legacy archive ownership.
    remaining = set(expected)
    with tarfile.open(archive, "r|gz") as source, tarfile.open(dest / "media.tar.gz", "w:gz") as target:
        for dirname in (".", "audio", "images", "staging", "temporary", "temporary/audio", "temporary/images"):
            header = tarfile.TarInfo(dirname)
            header.type, header.mode, header.uid, header.gid = tarfile.DIRTYPE, 0o700, 10001, 10001
            target.addfile(header)
        for member in source:
            if member.isdir():
                continue
            key = member.name.removeprefix("./")
            if not member.isreg() or key not in remaining:
                raise ValueError("Media archive changed during conversion")
            remaining.remove(key)
            header = tarfile.TarInfo("./" + key)
            header.size, header.mode, header.uid, header.gid = member.size, 0o600, 10001, 10001
            with source.extractfile(member) as stream:
                target.addfile(header, stream)
    if remaining:
        raise ValueError("Media archive lost a referenced file during conversion")
    hashes = "".join(f"{expected[key]}  ./{key}\n" for key in sorted(expected))
    (dest / "media.sha256").write_bytes(hashes.encode("utf-8"))


def verify_media(archive, expected):
    actual = {}
    with tarfile.open(archive, "r|gz") as source:
        for member in source:
            if member.isdir():
                continue
            key = member.name.removeprefix("./")
            if not member.isreg() or key in actual:
                raise ValueError("Unexpected entry in converted media")
            with source.extractfile(member) as stream:
                digest = hashlib.sha256()
                for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                    digest.update(chunk)
                actual[key] = digest.hexdigest()
    if actual != expected:
        raise ValueError("Converted media differs from the approved files")


def publish(container, backup, output, report, approval, verified):
    fields = ("appVersion", "schemaRevision", "segmentation", "databaseContentSha256")
    manifest = {key: report[key] for key in fields}
    manifest.update(formatVersion=1, timestampUtc=verified["verifiedAt"], configuration={},
                    legacyImportApproval=approval)
    if report["unsupportedDifficulties"]:
        manifest["legacyDifficultyDecisions"] = [
            dict(item, replacement=report["difficultyMappings"][item["id"]])
            for item in report["unsupportedDifficulties"]
        ]
    if output.exists():
        old = json.loads((output / "manifest.json").read_text(encoding="utf-8-sig"))
        if any(old.get(key) != value for key, value in manifest.items()) or any(
                sha(output / name) != old["files"].get(name) for name in BACKUP_FILES):
            raise ValueError("Output exists and differs from this verified import")
        verify_media(output / "media.tar.gz", report["mediaSha256"])
        print(f"Verified existing paired backup at {output}")
        return
    with tempfile.TemporaryDirectory(prefix=".taotale-import-", dir=output.parent) as temporary:
        stage = Path(temporary) / "bundle"
        stage.mkdir(mode=0o700)
        protect(stage)
        with (stage / "database.dump").open("xb") as stream:
            docker("exec", container, "pg_dump", "-U", "taotale", "-d", DB, "-Fc",
                   "--exclude-schema=legacy", "--no-owner", "--no-acl", stdout=stream)
        write_media(backup / "media.tgz", stage, report["mediaSha256"])
        verify_media(stage / "media.tar.gz", report["mediaSha256"])
        check_archives(backup, verified)
        manifest["files"] = {name: sha(stage / name) for name in BACKUP_FILES}
        (stage / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        stage.rename(output)
    print(f"Created paired backup at {output}")


def run(args):
    backup = args.backup.resolve(strict=True)
    verified = json.loads((backup / "verification.json").read_text(encoding="utf-8-sig"))
    check_archives(backup, verified)
    output = args.output and args.output.resolve()
    if output and (output.is_relative_to(backup) or backup.is_relative_to(output) or output.is_relative_to(ROOT)):
        raise ValueError("Choose a separate backup destination outside the source tree and input bundle")
    mappings = json.loads(args.difficulty_map.read_text(encoding="utf-8-sig")) if args.difficulty_map else {}
    if not isinstance(mappings, dict):
        raise ValueError("Expected a difficulty mapping object keyed by item UUID")
    image = docker("build", "-q", "-f", str(ROOT / "backend/Dockerfile"), "--target", "legacy-import",
                   str(ROOT), stdout=subprocess.PIPE).stdout.decode().strip()
    with postgres() as db:
        with (backup / "database.dump").open("rb") as stream:
            docker("exec", "-i", db, "pg_restore", "--no-owner", "--no-acl", "--single-transaction",
                   "--exit-on-error", "-U", "taotale", "-d", DB, stdin=stream)
        psql(db, ISOLATE)
        source_counts = counts(db, "legacy")
        if source_counts.keys() != LEGACY_TABLES:
            raise ValueError("Unsupported legacy table inventory")
        if source_counts != {name: value["rows"] for name, value in verified["perTable"].items()}:
            raise ValueError("Restored source counts differ from TAO-01 verification")
        converter = subprocess.run(["docker", "run", "--rm", "-i", "--network", f"container:{db}",
                                    "-v", f"{backup / 'media.tgz'}:/backup/media.tgz:ro",
                                    image, "-verified-at", verified["verifiedAt"]],
                                   input=json.dumps(mappings).encode(), stdout=subprocess.PIPE)
        if converter.returncode:
            if converter.stdout:
                print(converter.stdout.decode("utf-8").strip())
            raise ValueError("Conversion did not pass validation")
        report = json.loads(converter.stdout)
        check_archives(backup, verified)
        report.update(sourceArchives=verified["archives"], sourceRows=source_counts, targetRows=counts(db, "public"),
                      difficultyMappings=mappings,
                      databaseContentSha256=hashlib.sha256(psql(db, (ROOT / "scripts/backup-snapshot.sql").read_bytes())).hexdigest())
        approval = fingerprint(report)
        print(json.dumps(dict(report, approval=approval), indent=2))
        if output:
            if args.approve != approval:
                raise ValueError("Approval does not match this dry-run report")
            publish(db, backup, output, report, approval, verified)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup", type=Path, help="verified TAO-01 backup directory")
    parser.add_argument("--difficulty-map", type=Path, help="owner-selected JSON replacements by item UUID")
    parser.add_argument("--approve", help="approved dry-run report SHA-256")
    parser.add_argument("--output", type=Path, help="write a paired backup after approval")
    options = parser.parse_args()
    if bool(options.output) != bool(options.approve):
        parser.error("--output and --approve are used together")
    try:
        run(options)
    except (OSError, ValueError, KeyError, RuntimeError, subprocess.CalledProcessError) as exc:
        sys.exit(str(exc))
