#!/bin/sh
set -eu

backup_dir=${BACKUP_DIR:-/backups}
original=${PGDATABASE:?PGDATABASE is required}
app_user=${DATABASE_USER:-millete_app}

psql_checked() {
    psql -X -w -v ON_ERROR_STOP=1 "$@"
}

set -- "$backup_dir"/*.sql.gz
if [ ! -f "$1" ]; then
    echo "No backups available in $backup_dir" >&2
    exit 1
fi

# These are the timestamped, plain SQL gzip archives created by Millete.
list=$(ls -1t -- "$@")
printf 'Available backups:\n%s\n' "$(printf '%s\n' "$list" | nl -ba)"
printf "Enter backup number to restore (or 'q' to quit): "
read -r selection || exit 20
case "$selection" in
    q) exit 20 ;;
    ''|0|*[!0-9]*) echo 'Invalid selection' >&2; exit 1 ;;
esac
backup=$(printf '%s\n' "$list" | sed -n "${selection}p")
[ -f "$backup" ] || { echo 'Invalid selection' >&2; exit 1; }

printf 'Restore trusted Millete backup %s to %s? The current database will be retained. (y/N): ' \
    "$(basename -- "$backup")" "$original"
IFS= read -r confirm || exit 20
[ "$confirm" = y ] || exit 20

scratch=$(mktemp -d)
staged=false
cleanup() {
    status=$?
    if [ "$staged" = true ]; then
        psql_checked -d postgres -v staging="$staging" <<'SQL' || true
DROP DATABASE IF EXISTS :"staging";
SQL
    fi
    rm -rf -- "$scratch"
    return "$status"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

gzip -t -- "$backup"

id=$(psql_checked -d postgres -At -c "SELECT pg_backend_pid() || '_' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS')")
staging="millete_restore_$id"
previous="millete_previous_$id"
create_staging() {
    psql_checked -d postgres -v staging="$staging" <<'SQL'
CREATE DATABASE :"staging" TEMPLATE template0;
SQL
    staged=true
    psql_checked -d "$staging" -v app_user="$app_user" <<'SQL'
GRANT CONNECT ON DATABASE :"DBNAME" TO :"app_user";
GRANT USAGE, CREATE ON SCHEMA public TO :"app_user";
SQL
}

load_archive() (
    # Alpine's sh supports pipefail; require it rather than ignoring gzip status.
    set -o pipefail || exit 1
    {
        if [ "$1" = app ]; then printf '%s\n' 'SET ROLE :"app_user";'; fi
        gzip -dc -- "$backup"
    } | psql_checked -d "$staging" -v app_user="$app_user" -v VERBOSITY=verbose -f -
)

create_staging
if load_archive app 2>"$scratch/load-errors"; then
    cat "$scratch/load-errors" >&2
else
    cat "$scratch/load-errors" >&2
    if ! grep -q 'ERROR: *42501:' "$scratch/load-errors"; then exit 1; fi
    echo 'Retrying the trusted archive as administrator to preserve explicit ownership.'
    psql_checked -d postgres -v staging="$staging" <<'SQL'
DROP DATABASE :"staging";
SQL
    staged=false
    create_staging
    load_archive administrator
    psql_checked -d "$staging" -v app_user="$app_user" <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app_user";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_user";
SQL
fi

core_tables=$(psql_checked -d "$staging" -At -c "SELECT to_regclass('public.users') IS NOT NULL
    AND to_regclass('public.flyway_schema_history') IS NOT NULL")
if [ "$core_tables" != t ]; then
    echo 'The archive is missing core Millete tables; the current database was not changed.' >&2
    exit 1
fi

psql_checked -d "$staging" -v app_user="$app_user" <<'SQL'
SELECT to_regclass('millete_seed_control.initial_import') IS NOT NULL AS marked \gset
\if :marked
UPDATE millete_seed_control.initial_import SET imported = true WHERE NOT imported;
\endif
SET ROLE :"app_user";
SELECT 1 FROM public.users LIMIT 1;
SELECT 1 FROM public.flyway_schema_history LIMIT 1;
SQL

psql_checked -d postgres --single-transaction -v original="$original" -v staging="$staging" -v previous="$previous" -f - <<'SQL'
SELECT EXISTS(SELECT FROM pg_database WHERE datname = :'original') AS has_original \gset
\if :has_original
ALTER DATABASE :"original" RENAME TO :"previous";
\endif
ALTER DATABASE :"staging" RENAME TO :"original";
SQL
staged=false
printf 'Restoration completed. Any previous database was retained as %s.\n' "$previous"
