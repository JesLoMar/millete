#!/bin/sh
set -eu

APP_PASSWORD=${APP_DB_PASSWORD:-${DATABASE_PASSWORD:-}}
APP_USER=${DATABASE_USER:-millete_app}
ROTATE_APP_PASSWORD=${MILLETE_ROTATE_APP_PASSWORD:-false}
SEED_ON_INIT=${MILLETE_SEED_ON_INIT:-false}
export APP_PASSWORD APP_USER ROTATE_APP_PASSWORD SEED_ON_INIT

case "$ROTATE_APP_PASSWORD" in
    true|false) ;;
    *) echo 'MILLETE_ROTATE_APP_PASSWORD must be true or false.' >&2; exit 1 ;;
esac
case "$SEED_ON_INIT" in
    true|false) ;;
    *) echo 'MILLETE_SEED_ON_INIT must be true or false.' >&2; exit 1 ;;
esac

if [ "$APP_USER" = "$POSTGRES_USER" ]; then
    echo 'The application must use a separate, non-administrator database role.' >&2
    exit 1
fi

if [ -z "$APP_PASSWORD" ]; then
    echo "ERROR: APP_DB_PASSWORD or DATABASE_PASSWORD environment variable is required"
    exit 1
fi

psql -X -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv app_password APP_PASSWORD
\getenv app_user APP_USER
\getenv rotate ROTATE_APP_PASSWORD
\getenv seed_on_init SEED_ON_INIT
BEGIN;
SELECT EXISTS (
    SELECT FROM pg_roles AS app, pg_roles AS elevated
    WHERE app.rolname = :'app_user' AND pg_has_role(app.oid, elevated.oid, 'MEMBER')
    AND (elevated.rolsuper OR elevated.rolcreaterole OR elevated.rolcreatedb OR elevated.rolreplication
        OR elevated.rolbypassrls OR elevated.rolname IN ('pg_execute_server_program','pg_read_server_files','pg_write_server_files'))
) AS privileged \gset
\if :privileged
\warn Refusing to configure a privileged application role.
SELECT 1 / 0;
\endif
SELECT format('CREATE ROLE %I WITH LOGIN PASSWORD %L', :'app_user', :'app_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'app_user')
\gexec
\if :rotate
SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', :'app_user', :'app_password')
\gexec
\echo Application role password explicitly rotated.
\endif

GRANT CONNECT ON DATABASE :"DBNAME" TO :"app_user";
GRANT USAGE, CREATE ON SCHEMA public TO :"app_user";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app_user";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_user";
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_user";
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO :"app_user";

\if :seed_on_init
CREATE SCHEMA IF NOT EXISTS millete_seed_control;
CREATE TABLE IF NOT EXISTS millete_seed_control.initial_import (
    singleton boolean PRIMARY KEY CHECK (singleton),
    imported boolean NOT NULL DEFAULT false
);
INSERT INTO millete_seed_control.initial_import (singleton) VALUES (true) ON CONFLICT DO NOTHING;
GRANT USAGE ON SCHEMA millete_seed_control TO :"app_user";
GRANT SELECT, UPDATE (imported) ON millete_seed_control.initial_import TO :"app_user";
\endif
COMMIT;
SQL

echo "Application user '$APP_USER' setup complete."
