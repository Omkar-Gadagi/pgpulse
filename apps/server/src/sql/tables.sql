-- Every user table in the monitored database: size on disk, row counts,
-- how it's being read (sequential vs index scans) and vacuum/analyze history.
--
-- Size functions and pg_stat_user_tables need no table privileges, so the
-- read-only pg_monitor role can run this without being able to read any data.
SELECT t.relid::bigint                         AS relid,
       t.schemaname                            AS schema,
       t.relname                               AS name,
       pg_total_relation_size(t.relid)         AS total_bytes,   -- heap + indexes + TOAST
       pg_relation_size(t.relid)               AS table_bytes,   -- heap only
       pg_indexes_size(t.relid)                AS index_bytes,
       t.n_live_tup,
       t.n_dead_tup,
       t.n_mod_since_analyze,
       t.seq_scan,
       t.seq_tup_read,
       t.idx_scan,                                               -- NULL when the table has no index
       t.n_tup_ins,
       t.n_tup_upd,
       t.n_tup_del,
       t.n_tup_hot_upd,
       t.last_vacuum,
       t.last_autovacuum,
       t.last_analyze,
       t.last_autoanalyze,
       t.vacuum_count,
       t.autovacuum_count,
       (SELECT count(*) FROM pg_index i WHERE i.indrelid = t.relid)::int AS index_count
FROM pg_stat_user_tables t
ORDER BY total_bytes DESC;
