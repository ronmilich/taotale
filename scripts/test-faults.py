"""Verify the packaged mock service against disposable PostgreSQL and media volumes."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import uuid

ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def wait_for(check, message):
    end = time.monotonic() + 45
    while time.monotonic() < end:
        if check():
            return
        time.sleep(.25)
    raise TimeoutError(message)


def docker(*args, **options):
    return subprocess.run(["docker", *args], check=True, **options)


def ready_address(compose):
    address = compose("port", "api", "8080", capture_output=True).stdout.decode().strip()
    require(address.startswith("127.0.0.1:"), "API must publish on loopback")
    base = "http://" + address

    def ready():
        try:
            with urlopen(base + "/health/ready", timeout=3) as response:
                return json.load(response) == {"status": "ok"}
        except (URLError, TimeoutError, ConnectionError):
            return False

    wait_for(ready, "API did not become ready")
    return base


def call(base, path, data=None, *, key=None, expected_error=None, markers=()):
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Idempotency-Key"] = key
    body = None if data is None else json.dumps(data).encode()
    try:
        with urlopen(Request(base + path, body, headers), timeout=10) as response:
            require(not expected_error, "Expected request to fail")
            if response.headers.get_content_type() == "audio/mpeg":
                return response.read()
            return json.load(response)
    except HTTPError as error:
        raw = error.read()
        require(all(marker.encode() not in raw for marker in markers), "Private data in API error")
        detail = json.loads(raw)["error"]
        require((error.code, detail["code"]) == expected_error, "Unexpected API error")
        require(detail["requestId"] and detail["requestId"] == error.headers["X-Request-Id"],
                "Missing error correlation")


def exercise(compose, markers):
    def sql(statement):
        return compose("exec", "-T", "db", "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                       "-U", "taotale", "-d", "taotale", input=statement.encode(),
                       stdout=subprocess.PIPE).stdout.decode().strip()

    def container(service):
        return compose("ps", "-q", service, capture_output=True).stdout.decode().strip()

    base = ready_address(compose)
    api = container("api")
    def published_ports(service_id):
        ports = docker("inspect", "--format", "{{json .NetworkSettings.Ports}}", service_id,
                       capture_output=True)
        return {port: bindings for port, bindings in json.loads(ports.stdout).items() if bindings}

    require(not published_ports(container("db")), "PostgreSQL has a published port")
    api_ports = published_ports(api)
    require(set(api_ports) == {"8080/tcp"} and all(p["HostIp"] == "127.0.0.1" for p in api_ports["8080/tcp"]),
            "Unexpected published API address")
    require(call(base, "/api/v1/system/status")["speech"]["provider"] == "mock", "Expected mock speech")
    title, source = markers[:2]
    payload = {"languageCode": "zh-CN", "title": title, "sourceText": source}

    # Force a normal application write to fail inside PostgreSQL, after validation.
    sql("ALTER TABLE library_items ADD CONSTRAINT fault_write CHECK (false) NOT VALID")
    call(base, "/api/v1/items", payload, expected_error=(503, "SERVICE_UNAVAILABLE"), markers=markers)
    book = {"languageCode": "zh-CN", "title": title, "topics": [title],
            "items": [{"title": title, "text": source}]}
    call(base, "/api/v1/import/library", {"items": [], "series": [book]}, key=str(uuid.uuid4()),
         expected_error=(503, "SERVICE_UNAVAILABLE"), markers=markers)
    require(sql("SELECT count(*) FROM library_series") == "0" and
            sql("SELECT count(*) FROM topics") == "8", "Failed import left a Series or Topic")
    sql("ALTER TABLE library_items DROP CONSTRAINT fault_write")
    require(sql("SELECT count(*) FROM library_items") == "0", "Failed write left a row")
    draft = call(base, "/api/v1/items", payload)
    item = "/api/v1/items/" + draft["id"]
    intent = {"expectedVersion": draft["version"]}
    key = str(uuid.uuid4())
    job = call(base, item + "/audio/generate", intent, key=key)
    require(call(base, item + "/audio/generate", intent, key=key) == job, "Replay created a new job")
    wait_for(lambda: call(base, item + "/audio/generations/" + job["generationId"])["status"] == "READY",
             "Mock recording did not reach READY")
    call(base, item + "/publish", intent)
    original = call(base, item)
    audio = item + "/audio?audioAssetId=" + original["audioAssetId"]
    recording = call(base, audio)
    require(recording and original.get("transcript"), "Published pair is incomplete")

    # Run as the same unprivileged user that writes the staging file.
    rev = call(base, item + "/revisions", {})
    path = item + "/revisions/" + rev["id"]
    revision_key = str(uuid.uuid4())
    revision_intent = {"expectedVersion": rev["version"]}
    compose("exec", "-T", "api", "chmod", "0500", "/var/lib/taotale/media/staging")
    failed = call(base, path + "/audio/generate", revision_intent, key=revision_key)
    wait_for(lambda: call(base, path)["audioStatus"] == "FAILED", "Permission failure was not persisted")
    require(call(base, path)["errorCode"] == "STORAGE_PERMISSION_DENIED", "Wrong storage diagnosis")
    compose("exec", "-T", "api", "chmod", "0700", "/var/lib/taotale/media/staging")
    print("PASS database write rollback, generation replay and read-only staging", flush=True)

    compose("stop", "db")
    def exit_code():
        state = docker("inspect", "--format", "{{json .State}}", api, capture_output=True)
        result = json.loads(state.stdout)
        return result["Status"] == "exited" and result["ExitCode"] != 0

    wait_for(exit_code, "Worker did not stop after losing its database session")
    compose("up", "-d", "--wait", "db")
    saved = sql("SELECT checksum FROM schema_migrations WHERE version=1")
    require(len(saved) == 64 and all(c in "0123456789abcdef" for c in saved), "Invalid checksum fixture")
    sql("UPDATE schema_migrations SET checksum=repeat('0',64) WHERE version=1")
    compose("start", "api")
    wait_for(exit_code, "API accepted altered migration history")
    logs = compose("logs", "--no-color", "api", capture_output=True).stdout
    require(b"database migration history does not match" in logs, "Missing migration diagnosis")
    sql(f"UPDATE schema_migrations SET checksum='{saved}' WHERE version=1")
    compose("start", "api")
    base = ready_address(compose)
    require(call(base, path + "/audio/generate", revision_intent, key=revision_key) == failed,
            "Restart did not replay the failed revision receipt")
    require(call(base, path)["errorCode"] == "STORAGE_PERMISSION_DENIED", "Restart retried a failed job")
    require(call(base, item) == original and call(base, audio) == recording, "Published pair changed")
    print("PASS database outage, checksum refusal and published recording after restart", flush=True)

    # This browser fixture corrupts timing and interrupts a media read on the served app.
    subprocess.run(["node", "node_modules/@playwright/test/cli.js", "test", "reader.spec.ts",
                    "--grep", "through corrupt timing", "--reporter=line"], cwd=ROOT / "frontend",
                   env=dict(os.environ, TAOTALE_E2E_URL=base), check=True)
    with tempfile.TemporaryDirectory() as directory:
        output = Path(directory)
        docker("cp", api + ":/opt/taotale/frontend", str(output / "client"))
        logs = compose("logs", "--no-color", "api", "db", capture_output=True).stdout
        require(b"http request" in logs and b"fault_write" in logs, "Expected API and database error logs")
        (output / "services.log").write_bytes(logs)
        for file in output.rglob("*"):
            if file.is_file():
                content = file.read_bytes()
                require(all(m.encode() not in content for m in markers), "Private marker in logs or bundle")
        docker("run", "--rm", "--network", "none", "--mount", f"type=bind,src={output},dst=/scan,readonly",
               "ghcr.io/gitleaks/gitleaks:v8.30.1", "dir", "--redact", "--no-banner", "/scan")
    print("PASS privacy markers and Gitleaks on the shipped client and both service logs", flush=True)


def main():
    project = "taotale-fault-" + uuid.uuid4().hex
    markers = ["tao49" + uuid.uuid4().hex for _ in range(4)]
    env = dict(os.environ, POSTGRES_PASSWORD=markers[2], AZURE_SPEECH_KEY=markers[3],
               AZURE_SPEECH_REGION="", PORT="0", TAOTALE_BACKEND_TARGET="mock-runtime",
               TAOTALE_DEV_ORIGIN="", CLEANUP_INTERVAL="1h",
               TTS_MAX_GENERATIONS_PER_HOUR="60", TTS_MAX_CONCURRENT_GENERATIONS="2")

    def compose(*args, **options):
        return docker("compose", "-p", project, "--env-file", str(ROOT / "infra/.env.example"),
                      "-f", str(ROOT / "infra/compose.yaml"), *args, env=env, **options)

    try:
        compose("up", "--build", "-d", "--wait")
        exercise(compose, markers)
    finally:
        compose("down", "--volumes", "--rmi", "local")


if __name__ == "__main__":
    main()
