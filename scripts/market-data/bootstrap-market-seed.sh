#!/bin/sh
set -eu

root=${SEED_ROOT:-/market-seed/seeds}
export PGCONNECT_TIMEOUT=${PGCONNECT_TIMEOUT:-3}

query() {
    psql -X -w -v ON_ERROR_STOP=1 -At -c "$1"
}

readiness="SELECT CASE
    WHEN to_regclass('millete_seed_control.initial_import') IS NULL THEN 'skip'
    WHEN to_regclass('public.asset_prices') IS NULL OR to_regclass('public.shared_assets') IS NULL
        OR to_regclass('public.fx_rates') IS NULL THEN 'waiting'
    ELSE 'ready' END"
attempts=0
until state=$(query "$readiness" 2>/dev/null) && [ "$state" != waiting ]; do
    attempts=$((attempts + 1))
    if [ "$attempts" -ge 120 ]; then
        echo 'Market tables were not ready in time; initial import is still pending.' >&2
        exit 1
    fi
    sleep 2
done
if [ "$state" = skip ]; then
    echo 'Existing or already seeded database: no market data imported.'
    exit 0
fi

[ "$state" = ready ] || exit 1
cd "$root"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT

# Check and import on one connection: a restore cannot rename an in-use DB.
append_seed() {
    printf '\n-- Import bundle: %s\n' "$1"
    # Bundled/generated standalone SQL has one BEGIN and COMMIT. The importer
    # supplies an outer transaction covering every bundle and the marker.
    sed -e '/^BEGIN;[[:space:]]*$/d' -e '/^COMMIT;[[:space:]]*$/d' "$1"
}

{
    cat <<'SQL'
BEGIN;
SELECT EXISTS(SELECT FROM pg_roles WHERE pg_has_role(current_user, oid, 'MEMBER')
    AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls
        OR rolname IN ('pg_execute_server_program','pg_read_server_files','pg_write_server_files'))) AS privileged \gset
\if :privileged
\warn Market seed must not run with an administrative role.
SELECT 1 / 0;
\endif
SELECT pg_advisory_xact_lock(hashtextextended('millete-market-seed-bootstrap-v1', 0));
SELECT to_regclass('millete_seed_control.initial_import') IS NOT NULL AS marked \gset
\if :marked
SELECT EXISTS(SELECT FROM millete_seed_control.initial_import WHERE NOT imported) AS pending \gset
\if :pending
SQL
    append_seed crypto-prices-2024-11-04_2026-11-04.sql
    append_seed fx-rates-2026-01-01_2026-11-07.sql
    for batch in daily/????-??-??_????-??-??; do
        [ -d "$batch" ] || continue
        case "$batch" in *[!0-9/_a-z-]*) echo "Invalid seed batch: $batch" >&2; exit 1 ;; esac
        append_seed "$batch/crypto.sql"
        append_seed "$batch/fx.sql"
    done
    cat <<'SQL'
UPDATE millete_seed_control.initial_import SET imported = true WHERE NOT imported;
\echo Initial market data imported.
\endif
\endif
COMMIT;
SQL
} > "$scratch/import.sql"
psql -X -w -v ON_ERROR_STOP=1 -q -f "$scratch/import.sql"
