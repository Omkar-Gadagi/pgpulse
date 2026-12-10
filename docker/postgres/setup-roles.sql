-- ─────────────────────────────────────────────────────────────
-- Least-privilege database roles. Runs as the superuser on EVERY
-- `docker compose up` (the db-setup service), so it also fixes volumes
-- created by older versions, and changing a password in .env takes effect.
-- Every statement is safe to run again.
-- psql variables: :reader_user, :reader_password, :app_user, :app_password
--
--   reader_user  pg_monitor, read-only, may connect to demo_shop only
--   app_user     owns the pgpulse database (users, sessions, alerts, history)
--                and nothing else: not a superuser, can't create roles or databases
-- ─────────────────────────────────────────────────────────────

SELECT format('CREATE ROLE %I LOGIN', :'app_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user') \gexec
ALTER ROLE :"app_user" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'app_password';

-- Keep the reader's password in step with READER_PASSWORD in .env
ALTER ROLE :"reader_user" WITH PASSWORD :'reader_password';

-- Who may connect where: nobody by default, then one database per role
REVOKE CONNECT ON DATABASE demo_shop FROM PUBLIC;
REVOKE CONNECT ON DATABASE pgpulse FROM PUBLIC;
GRANT CONNECT ON DATABASE demo_shop TO :"reader_user";
ALTER DATABASE pgpulse OWNER TO :"app_user";

-- Tables created before this role existed belong to the superuser. Hand them
-- over (indexes and serial sequences move with their table).
\connect pgpulse
SELECT format('ALTER TABLE public.%I OWNER TO %I', tablename, :'app_user')
FROM pg_tables
WHERE schemaname = 'public' AND tableowner <> :'app_user' \gexec
