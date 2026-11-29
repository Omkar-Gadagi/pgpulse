-- Every index on a user table: size, how often it's used, and what it is.
-- idx_scan = 0 on a non-unique index means it has never been used for a read
-- since statistics were last reset, yet every INSERT/UPDATE still pays to
-- maintain it.
SELECT s.indexrelid::bigint                AS indexrelid,
       s.relid::bigint                     AS relid,
       s.schemaname                        AS schema,
       s.relname                           AS table_name,
       s.indexrelname                      AS name,
       pg_relation_size(s.indexrelid)      AS bytes,
       s.idx_scan,
       s.idx_tup_read,
       s.last_idx_scan,                    -- PostgreSQL 16+
       i.indisunique                       AS is_unique,
       i.indisprimary                      AS is_primary,
       i.indisvalid                        AS is_valid,
       pg_get_indexdef(s.indexrelid)       AS definition
FROM pg_stat_user_indexes s
JOIN pg_index i ON i.indexrelid = s.indexrelid
ORDER BY bytes DESC;
