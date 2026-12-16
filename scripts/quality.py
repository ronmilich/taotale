"""Run the F7 browser, visual and performance checks on a fresh mock-speech Compose stack."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import time
import uuid
from urllib.error import URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
STORIES = {
    "zh-CN": ("清晨的茶馆", "清晨，茶馆开门了。窗外的花带着露水。", "茶香飘过窗边。院子里有人在听鸟叫。"),
    "ko-KR": ("아침의 찻집", "아침이에요. 찻집에 가요. 창문을 열었어요.", "창밖에 나무가 있어요. 찻잔에 햇살이 내려요."),
}


def request(base, path, data=None, content_type="application/json", headers=None):
    if isinstance(data, dict):
        data = json.dumps(data).encode()
    req = Request(base + path, data=data, headers={"Content-Type": content_type, **(headers or {})})
    with urlopen(req, timeout=15) as reply:
        return json.load(reply)


def templates(base):
    result = {}
    for lang, (title, short, paragraph) in STORIES.items():
        for variant, text in (("short", short), ("long", short + "\n\n" + (paragraph + "\n") * 35)):
            # A real upload, validated mock recording, and published pin for each template.
            cover = request(base, "/api/v1/storage/images",
                            (ROOT / "frontend/src/features/library/hangzhou-tea.webp").read_bytes(), "image/webp")
            item = request(base, "/api/v1/items", {"title": title, "sourceText": text, "languageCode": lang,
                           "description": "A morning at the tea house", "coverImageId": cover["id"]})
            path = "/api/v1/items/" + item["id"]
            job = request(base, path + "/audio/generate", {"expectedVersion": item["version"]},
                          headers={"Idempotency-Key": str(uuid.uuid4())})
            for _ in range(100):
                status = request(base, path + "/audio/generations/" + job["generationId"])["status"]
                if status == "READY":
                    break
                if status == "FAILED":
                    raise RuntimeError("F7 mock recording failed validation")
                time.sleep(.15)
            else:
                raise TimeoutError("F7 mock recording timed out")
            request(base, path + "/publish", {"expectedVersion": item["version"]})
            result[lang + "-" + variant] = item["id"]
    return result


def run(output):
    project = "taotale-qa-" + uuid.uuid4().hex
    env = dict(os.environ, POSTGRES_PASSWORD=uuid.uuid4().hex, PORT="0", TAOTALE_BACKEND_TARGET="mock-runtime",
               AZURE_SPEECH_KEY="", AZURE_SPEECH_REGION="")
    def compose(*args, **options):
        return subprocess.run(["docker", "compose", "--env-file", str(ROOT / "infra/.env.example"), "-f",
                               str(ROOT / "infra/compose.yaml"), "-p", project, *args], env=env, check=True, **options)
    def sql(script):
        return compose("exec", "-T", "db", "psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-U", "taotale",
                       "-d", "taotale", input=script, stdout=subprocess.PIPE).stdout
    output.mkdir(parents=True, exist_ok=True)
    try:
        compose("up", "--wait", "--build")
        address = compose("port", "api", "8080", capture_output=True, text=True).stdout.strip()
        if not address.startswith("127.0.0.1:"):
            raise RuntimeError("Expected an isolated loopback service")
        base = "http://" + address
        for _ in range(60):
            try:
                request(base, "/health/ready")
                break
            except URLError:
                time.sleep(.25)
        else:
            raise TimeoutError("Mock stack did not become ready")
        items = templates(base)
        files = sql(Path(__file__).with_name("f7.sql").read_bytes())
        if len(files.splitlines()) != 996:
            raise ValueError("Unexpected F7 recording count")
        compose("exec", "-T", "api", "sh", "-ec",
                'cd "$MEDIA_ROOT"; while IFS="|" read -r src dst; do ln -- "$src" "$dst"; done', input=files)
        counts = sql(b"""SELECT language_code,count(*) FILTER (WHERE published_at IS NOT NULL),
            count(*) FILTER (WHERE published_at IS NULL),(SELECT count(*) FROM vocabulary_entries v
            WHERE v.language_code=i.language_code),(SELECT count(*) FROM topics),
            count(DISTINCT series_id),count(series_id) FROM library_items i
            GROUP BY language_code ORDER BY language_code;""")
        if counts.splitlines() != [b"ko-KR|500|50|5000|100|20|200", b"zh-CN|500|50|5000|100|20|200"]:
            raise ValueError("Incomplete F7 dataset")
        series = dict(line.split("|") for line in sql(
            b"SELECT language_code,id FROM library_series WHERE title='F7 Series 20'").decode().splitlines())
        # Exercise the generated query itself, including its projection and pagination.
        source = (ROOT / "backend/internal/persistence/queries/browse.sql.go").read_text(encoding="utf8")
        query = source.split("const browseLibrary = `", 1)[1].split("`", 1)[0]
        for name, args in {
            "default": "0,8,'','zh-CN','all',false,'','all','all',false,NULL,'newest'",
            "combined": "0,8,'advanced','ko-KR','all',true,'','published','in_progress',false,NULL,'title_asc'",
        }.items():
            plan = sql(f"PREPARE browse AS {query}; EXPLAIN (ANALYZE, BUFFERS) EXECUTE browse({args});".encode())
            (output / f"browse-{name}.txt").write_bytes(plan)
        dist = "/opt/taotale/frontend/"
        names = compose("exec", "-T", "api", "find", dist, "-type", "f", capture_output=True, text=True).stdout.splitlines()
        assets = ["/" + name.removeprefix(dist) for name in names if name.endswith((".js", ".mjs", ".css"))]
        config = {"base": base, "items": items, "series": series, "assets": assets, "output": str(output.resolve())}
        subprocess.run(["node", "scripts/quality.mjs"], cwd=ROOT / "frontend", check=True,
                       input=json.dumps(config).encode())
    finally:
        compose("down", "--volumes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / ".work/quality")
    run(parser.parse_args().output)
