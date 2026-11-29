-- When usage counters (scans, tuples) started counting. NULL if the stats were
-- never reset, in which case they cover the database's whole lifetime.
SELECT stats_reset
FROM pg_stat_database
WHERE datname = current_database();
