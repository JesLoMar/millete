#!/bin/sh
set -eu

# Requires an empty, freshly migrated disposable PostgreSQL fixture.
[ "${MILLETE_TEST_DISPOSABLE:-}" = true ] || exit 2
root=${SEED_ROOT:?Set SEED_ROOT to the real bundled seeds inside the fixture}
repo=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

snapshot() {
    psql -XwAt -v ON_ERROR_STOP=1 -c \
        'SELECT imported, (SELECT count(*) FROM shared_assets),
         (SELECT count(*) FROM asset_prices), (SELECT count(*) FROM fx_rates)
         FROM millete_seed_control.initial_import'
}

fingerprint() {
    psql -XwAt -v ON_ERROR_STOP=1 -c '
        SELECT oid FROM pg_database WHERE datname = current_database();
        SELECT to_jsonb(t) FROM shared_assets t ORDER BY 1;
        SELECT to_jsonb(t) FROM asset_prices t ORDER BY 1;
        SELECT to_jsonb(t) FROM fx_rates t ORDER BY 1;
        SELECT to_jsonb(t) FROM millete_seed_control.initial_import t ORDER BY 1;
    ' > "$1"
}

[ "$(snapshot)" = 'f|0|0|0' ]
fingerprint "$tmp/before"
cp "$root/crypto-prices-2024-11-04_2026-11-04.sql" "$tmp/"
fx=fx-rates-2026-01-01_2026-11-07.sql
cp "$root/$fx" "$tmp/$fx"
printf '\nSELECT 1/0;\n' >> "$tmp/$fx"
rc=0
SEED_ROOT="$tmp" sh "$repo/scripts/market-data/bootstrap-market-seed.sh" \
    > "$tmp/stdout" 2> "$tmp/stderr" || rc=$?
[ "$rc" -eq 3 ]
grep -q 'ERROR:  division by zero$' "$tmp/stderr"
fingerprint "$tmp/after"
cmp "$tmp/before" "$tmp/after"
sh "$repo/scripts/market-data/bootstrap-market-seed.sh"
[ "$(snapshot)" = 't|50|33327|886' ]
fingerprint "$tmp/retry"
[ "$(sed -n '1p' "$tmp/before")" = "$(sed -n '1p' "$tmp/retry")" ]
