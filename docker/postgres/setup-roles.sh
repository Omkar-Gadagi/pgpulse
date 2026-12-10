#!/bin/bash
# Runs setup-roles.sql as the superuser (see the db-setup service in docker-compose.yml).
# Passwords travel as psql variables, so none is written into SQL or shown in logs.
set -euo pipefail

psql -X -q -v ON_ERROR_STOP=1 \
  --dbname postgres \
  -v reader_user="$READER_USER" \
  -v reader_password="$READER_PASSWORD" \
  -v app_user="$APP_DB_USER" \
  -v app_password="$APP_DB_PASSWORD" \
  -f /pgpulse/setup-roles.sql
echo "[db-setup] roles ready: $APP_DB_USER owns pgpulse, $READER_USER reads demo_shop"
