\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET TIME ZONE 'UTC';
SET bytea_output = 'hex';
SELECT format(
    'SELECT %L; SELECT encode(sha256(convert_to(to_jsonb(t)::text, ''UTF8'')), ''hex'') AS digest FROM %I.%I t ORDER BY digest;',
    tablename, schemaname, tablename
)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename COLLATE "C"
\gexec
SELECT to_jsonb(s)::text FROM pg_sequences s WHERE schemaname = 'public' ORDER BY sequencename COLLATE "C";
COMMIT;
