"""Compare the TAO-01 archive and the actual converted backup in an isolated database."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy

tools = runpy.run_path(str(Path(__file__).with_name("import-legacy.py")))

# Compare values and multiplicities in both directions. Only aggregate counts
# leave PostgreSQL; original articles, vocabulary and timing stay private.
CHECKS = {
    "owner": ("id, created_at, updated_at FROM legacy.users", "id, created_at, updated_at FROM users"),
    "topics": (
        "id,user_id,name,name_key,system_key,light_bg_color,light_text_color,dark_bg_color,dark_text_color,created_at,updated_at FROM legacy.topic_tags",
        "id,user_id,name,name_key,system_key,light_background,light_text,dark_background,dark_text,created_at,updated_at FROM topics"),
    "items": (
        """id,user_id,'zh-CN'::text,title,text,description,notes,
        CASE WHEN m.value IS NULL THEN lower(difficulty::text) ELSE m.value->>'replacement' END,
        false,voice_id,speaking_rate,version,published_at,created_at,updated_at,active_audio_asset_id,image_id
        FROM legacy.library_items i LEFT JOIN jsonb_array_elements(:'mappings'::jsonb) m
        ON m.value->>'id'=i.id::text WHERE m.value IS NULL OR m.value->>'original'=difficulty::text""",
        """id,user_id,language_code,title,source_text,description,notes,difficulty,is_favorite,voice_id,speaking_rate,
        version,published_at,created_at,updated_at,active_audio_asset_id,cover_image_id FROM library_items"""),
    "working revisions": (
        "id,item_id,base_audio_asset_id,text,voice_id,speaking_rate,version,created_at,updated_at FROM legacy.working_revisions",
        "id,item_id,base_audio_asset_id,source_text,voice_id,speaking_rate,version,created_at,updated_at FROM working_revisions"),
    "recordings and segments": (
        """id,owner_id,'zh-CN'::text,'azure'::text,voice_id,speaking_rate,'zh-cn-legacy-v1'::text,'1.0.0'::text,
        segmentation_version,source_fingerprint,storage_key,content_type,size_bytes,duration_ms,segments,created_at FROM legacy.audio_assets""",
        """id,user_id,language_code,provider_id,voice_id,speaking_rate,strategy_id,strategy_version,fingerprint_format_version,
        source_fingerprint,storage_key,content_type,byte_size,duration_ms,segments,created_at FROM audio_assets"""),
    "covers": (
        "id,owner_id,storage_key,content_type,size_bytes,width,height,expires_at,created_at FROM legacy.media_images",
        "id,owner_id,storage_key,content_type,size_bytes,width,height,expires_at,created_at FROM media_images"),
    "vocabulary": (
        """id,user_id,'zh-CN'::text,word,normalized_word,pinyin,CASE WHEN nullif(trim(pinyin),'') IS NOT NULL THEN 'pinyin' END,
        meaning,note,is_acquired,source_item_id,created_at,updated_at FROM legacy.vocabulary_items""",
        """id,user_id,language_code,word,normalized_word_key,reading,reading_system,meaning,note,status='ACQUIRED',
        source_item_id,created_at,updated_at FROM vocabulary_entries"""),
    "vocabulary provenance": (
        """v.id,r.library_item_id,r.added_at,r.manual_linked OR v.source_item_id IS NOT DISTINCT FROM r.library_item_id,r.auto_linked
        FROM legacy.vocabulary_items v JOIN legacy.vocabulary_references r ON r.vocabulary_item_id=v.id
        UNION ALL SELECT v.id,v.source_item_id,v.created_at,true,false FROM legacy.vocabulary_items v
        WHERE v.source_item_id IS NOT NULL AND NOT EXISTS (SELECT FROM legacy.vocabulary_references r
        WHERE (r.vocabulary_item_id,r.library_item_id)=(v.id,v.source_item_id))""",
        "vocabulary_entry_id,library_item_id,added_at,manual_linked,auto_linked FROM vocabulary_references"),
    "item topics": ("item_id,tag_id FROM legacy.item_tags", "item_id,topic_id FROM item_topics"),
    "word topics": ("vocabulary_item_id,tag_id FROM legacy.vocabulary_tags", "vocabulary_entry_id,topic_id FROM vocabulary_topics"),
    "live generation history": (
        """id,owner_id,idempotency_key,text,source_fingerprint,voice_id,speaking_rate,status::text,audio_asset_id,
        error_code,created_at,started_at,heartbeat_at,completed_at FROM legacy.audio_generations g
        WHERE target_type::text='TEMP_PREVIEW' OR (target_type::text='SAVED_DRAFT' AND EXISTS
        (SELECT FROM legacy.library_items i WHERE i.id=g.target_id)) OR (target_type::text='WORKING_REVISION'
        AND EXISTS (SELECT FROM legacy.working_revisions r WHERE r.id=g.target_id))""",
        """id,user_id,idempotency_key,source_text,source_fingerprint,voice_id,speaking_rate,status,audio_asset_id,
        error_code,created_at,started_at,heartbeat_at,completed_at FROM audio_generations"""),
}


def verify(source, converted):
    verification = json.loads((source / "verification.json").read_text(encoding="utf-8-sig"))
    manifest = json.loads((converted / "manifest.json").read_text(encoding="utf-8-sig"))
    tools["check_archives"](source, verification)
    for name in tools["BACKUP_FILES"]:
        if tools["sha"](converted / name) != manifest["files"][name]:
            raise ValueError(f"Converted checksum mismatch for {name}")
    with tools["postgres"]() as db:
        for folder in (source, converted):
            with (folder / "database.dump").open("rb") as stream:
                tools["docker"]("exec", "-i", db, "pg_restore", "--single-transaction", "--no-owner", "--no-acl",
                                "-U", "taotale", "-d", tools["DB"], stdin=stream)
            if folder == source:
                tools["psql"](db, tools["ISOLATE"])
        digest = hashlib.sha256(tools["psql"](db, Path(__file__).with_name("backup-snapshot.sql").read_bytes())).hexdigest()
        if digest != manifest["databaseContentSha256"]:
            raise ValueError("Restored logical database digest mismatch")
        for label, (old, new) in CHECKS.items():
            query = f"""WITH a AS (SELECT {old}), b AS (SELECT {new}),
                differences AS ((TABLE a EXCEPT ALL TABLE b) UNION ALL (TABLE b EXCEPT ALL TABLE a))
                SELECT (SELECT count(*) FROM a), (SELECT count(*) FROM differences);"""
            # psql performs SQL literal quoting for mapping values.
            values = tools["docker"]("exec", "-i", db, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-v",
                                     "mappings=" + json.dumps(manifest.get("legacyDifficultyDecisions", [])),
                                     "-U", "taotale", "-d", tools["DB"], input=query.encode(), capture_output=True)
            count, differences = map(int, values.stdout.split(b"|"))
            if differences:
                raise ValueError(f"{label}: {differences} differing rows")
            print(f"{label}: {count} matched")
        rows = tools["psql"](db, b"""SELECT json_object_agg(storage_key,encode(sha256,'hex')) FROM
            (SELECT storage_key,sha256 FROM audio_assets UNION ALL SELECT storage_key,sha256 FROM media_images) f;""")
        files = json.loads(rows) or {}
        for archive in (source / "media.tgz", converted / "media.tar.gz"):
            tools["verify_media"](archive, files)
        print(f"{len(files)} original and converted media files matched the restored database")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("converted", type=Path)
    args = parser.parse_args()
    verify(args.source, args.converted)
