#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

mkdir "$scratch/bin" "$scratch/backups"
cat > "$scratch/bin/psql" <<'STUB'
#!/bin/sh
if [ "$#" -gt 0 ] && [ "$1" = '-X' ]; then
    case "$*" in
        *pg_backend_pid*) printf '123_456\n'; exit 0 ;;
        *to_regclass*) printf 't\n'; exit 0 ;;
    esac
fi
sql=$(cat)
printf '%s\n' "$sql" >> "$FIXTURE_LOG"
case "$sql" in
    *'SET ROLE'*) [ "${FAIL_LOAD:-0}" -eq 0 ] ;;
esac
STUB
chmod +x "$scratch/bin/psql"
export PATH="$scratch/bin:$PATH" FIXTURE_LOG="$scratch/log"
export BACKUP_DIR="$scratch/backups" PGDATABASE=millete_fixture PGUSER=postgres
export POSTGRES_USER=postgres POSTGRES_DB="$PGDATABASE" DATABASE_USER=millete_app
export APP_DB_PASSWORD="test'fixture"
if DATABASE_USER=postgres sh "$repo/scripts/init-app-user.sh"; then
    echo 'Initializing with the administrator role was accepted' >&2
    exit 1
fi
[ ! -e "$FIXTURE_LOG" ]
if MILLETE_ROTATE_APP_PASSWORD=treu sh "$repo/scripts/init-app-user.sh"; then
    echo 'Malformed rotation flag was accepted' >&2
    exit 1
fi
[ ! -e "$FIXTURE_LOG" ]
sh "$repo/scripts/init-app-user.sh"
grep -q 'CREATE ROLE %I WITH LOGIN PASSWORD %L' "$FIXTURE_LOG"
grep -q 'ALTER ROLE %I WITH LOGIN PASSWORD %L' "$FIXTURE_LOG"
if grep -q "test'fixture" "$FIXTURE_LOG"; then exit 1; fi

printf 'malformed gzip\n' > "$BACKUP_DIR/backup.sql.gz"
: > "$FIXTURE_LOG"
if printf '1\ny\n' | sh "$repo/scripts/restore.sh"; then exit 1; fi
[ ! -s "$FIXTURE_LOG" ]

printf 'SELECT 1;\n' | gzip > "$BACKUP_DIR/backup.sql.gz"
export FAIL_LOAD=1
if printf '1\ny\n' | sh "$repo/scripts/restore.sh"; then exit 1; fi
if grep -q 'RENAME TO' "$FIXTURE_LOG"; then exit 1; fi
grep -q '^DROP DATABASE.*:"staging"' "$FIXTURE_LOG"

: > "$FIXTURE_LOG"
export FAIL_LOAD=0
for n in 2 3 4 5 6 7 8 9 10 11; do
    cp "$BACKUP_DIR/backup.sql.gz" "$BACKUP_DIR/backup-$n.sql.gz"
done
printf ' 11 \ny\n' | sh "$repo/scripts/restore.sh"
grep -q '^ALTER DATABASE :"original" RENAME TO :"previous";' "$FIXTURE_LOG"
grep -q '^ALTER DATABASE :"staging" RENAME TO :"original";' "$FIXTURE_LOG"
if grep -q '^DROP DATABASE' "$FIXTURE_LOG"; then exit 1; fi
