#!/bin/sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

mkdir "$scratch/bin" "$scratch/seeds"
cat > "$scratch/bin/psql" <<'STUB'
#!/bin/sh
while [ "$#" -gt 0 ]; do
    case "$1" in
        -c) printf '%s\n' "$FIXTURE_STATE"; exit 0 ;;
        -f)
            script=$2
            grep -q '^SELECT pg_advisory_xact_lock(' "$script" || exit 1
            grep -q '^\\if :marked' "$script" || exit 1
            grep -q '^\\if :pending' "$script" || exit 1
            [ "$(grep -c '^BEGIN;$' "$script")" -eq 1 ] || exit 1
            [ "$(grep -c '^COMMIT;$' "$script")" -eq 1 ] || exit 1
            if [ "${FIXTURE_STILL_MARKED:-true}" != true ]; then exit 0; fi
            grep '^-- Import bundle: ' "$script" >> "$FIXTURE_LOG"
            [ "${FIXTURE_FAIL:-false}" = false ] || exit 3
            grep -q '^UPDATE millete_seed_control.initial_import SET imported = true' "$script" || exit 1
            printf 'cleared\n' >> "$FIXTURE_LOG"
            exit 0 ;;
    esac
    shift
done
exit 1
STUB
chmod +x "$scratch/bin/psql"
export PATH="$scratch/bin:$PATH"
export SEED_ROOT="$scratch/seeds" FIXTURE_LOG="$scratch/log"
bootstrap="$repo/scripts/market-data/bootstrap-market-seed.sh"
for file in crypto-prices-2024-11-04_2026-11-04.sql fx-rates-2026-01-01_2026-11-07.sql; do
    printf 'BEGIN;\r\nSELECT 1;\r\nCOMMIT;\r\n' > "$SEED_ROOT/$file"
done
mkdir -p "$SEED_ROOT/daily/2026-11-04_2026-11-04"
touch "$SEED_ROOT/daily/2026-11-04_2026-11-04/crypto.sql" "$SEED_ROOT/daily/2026-11-04_2026-11-04/fx.sql"

FIXTURE_STATE=skip sh "$bootstrap"
[ ! -e "$FIXTURE_LOG" ]
FIXTURE_STATE=ready FIXTURE_STILL_MARKED=false sh "$bootstrap"
[ ! -e "$FIXTURE_LOG" ]
if FIXTURE_STATE=ready FIXTURE_FAIL=true sh "$bootstrap"; then
    echo 'Failed FX import was reported as success' >&2
    exit 1
fi
if grep -q '^cleared$' "$FIXTURE_LOG"; then exit 1; fi
: > "$FIXTURE_LOG"
FIXTURE_STATE=ready sh "$bootstrap"
[ "$(wc -l < "$FIXTURE_LOG")" -eq 5 ]
[ "$(tail -n 1 "$FIXTURE_LOG")" = cleared ]
