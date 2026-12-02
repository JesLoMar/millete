start_services() {
    action=$1
    shift

    case "$#:${1-}" in
        0:) mode=default ;;
        1:--with-ai) mode=with-ai ;;
        1:--without-ai) mode=without-ai ;;
        *)
            printf 'Usage: sh manage.sh %s [--with-ai|--without-ai]\n' "$action" >&2
            return 2
            ;;
    esac

    case "$action" in
        start)
            echo "Starting services..."
            set -- up -d
            ;;
        reload)
            echo "Recreating containers with new configuration..."
            set -- up -d --force-recreate --build
            ;;
    esac

    case "$mode" in
        with-ai)
            MILLETE_AI_ENABLED=true docker compose --profile ai "$@"
            ;;
        without-ai)
            COMPOSE_PROFILES= MILLETE_AI_ENABLED=false docker compose "$@" &&
                COMPOSE_PROFILES= MILLETE_AI_ENABLED=false docker compose --profile ai stop verdict
            ;;
        default)
            docker compose "$@"
            ;;
    esac
}

case "$1" in
    start|reload)
        start_services "$@"
        ;;
    stop)
        echo "Stopping services (data preserved)..."
        docker compose stop
        ;;
    restart)
        echo "Restarting containers..."
        echo "Note: For configuration or .env changes, use 'sh manage.sh reload' instead."
        docker compose restart
        ;;
    down)
        echo "Removing containers and internal networks (data preserved)..."
        docker compose down
        ;;
    status)
        echo "Container Status:"
        docker compose ps
        echo ""
        echo "Recent Backups:"
        ls -lh backups/ 2>/dev/null | tail -5
        ;;
    logs)
        if [ -z "$2" ]; then
            docker compose logs --tail=50 -f
        else
            docker compose logs --tail=50 -f "$2"
        fi
        ;;
    backup-now)
        echo "Executing manual backup..."
        docker compose exec db-backup sh -c '
            TIMESTAMP=$(date +%Y%m%d_%H%M%S)
            FILE="/backups/${PGDATABASE}_manual_${TIMESTAMP}.sql.gz"
            PGPASSWORD="${PGPASSWORD}" pg_dump -h "${PGHOST}" -U "${PGUSER}" -d "${PGDATABASE}" --no-owner --no-acl | gzip > "$FILE"
            echo "Backup successfully created: $(basename $FILE)"
        '
        ;;
    restore)
        echo "Stopping backend to release active database connections..."
        docker compose stop backend || exit $?
        echo ""
        docker compose run --rm -it db-backup sh /restore.sh
        RESTORE_EXIT=$?
        echo ""
        case "$RESTORE_EXIT" in
            0) echo "Restoration successful. Starting backend..." ;;
            20) echo "Restoration cancelled. Starting backend..." ;;
            *) echo "ERROR: Restoration failed (exit code: $RESTORE_EXIT). Starting backend..." >&2 ;;
        esac
        docker compose start backend || exit $?
        case "$RESTORE_EXIT" in 0|20) ;; *) exit "$RESTORE_EXIT" ;; esac
        ;;
    init)
        echo "Initializing production environment..."
        docker volume create millete_postgres_data 2>/dev/null && echo "✔ Docker volume created." || echo "ℹ Docker volume already exists."
        mkdir -p backups
        if chown 1000:1000 backups 2>/dev/null; then
            echo "✔ Backup folder permissions set up successfully."
        else
            echo "⚠ Warning: Could not set backup folder permissions."
            echo "  Please run: 'sudo chown -R 1000:1000 backups' if backups fail to write."
        fi
        if [ -f "scripts/init-app-user.sh" ]; then
            sed -i 's/\r$//' scripts/init-app-user.sh 2>/dev/null || true
            chmod +x scripts/init-app-user.sh
            echo "✔ Init script permissions set."
        else
            echo "⚠ Warning: scripts/init-app-user.sh not found."
        fi
        if [ -f "scripts/restore.sh" ]; then
            sed -i 's/\r$//' scripts/restore.sh 2>/dev/null || true
            chmod +x scripts/restore.sh
            echo "✔ Restore script fixed."
        fi
        echo ""
        echo "Initialization complete. You can now run: sh manage.sh start"
        ;;
    create-app-user)
        echo "Creating application user 'millete_app' in PostgreSQL..."
        docker compose exec postgres sh /docker-entrypoint-initdb.d/01-init-app-user.sh
        ;;
    fix-scripts)
        echo "Fixing script line endings (Windows to Unix)..."
        if [ -f "scripts/restore.sh" ]; then
            sed -i 's/\r$//' scripts/restore.sh
            echo "✔ scripts/restore.sh fixed."
        fi
        if [ -f "scripts/init-app-user.sh" ]; then
            sed -i 's/\r$//' scripts/init-app-user.sh
            echo "✔ scripts/init-app-user.sh fixed."
        fi
        if [ -f "manage.sh" ]; then
            sed -i 's/\r$//' manage.sh
            echo "✔ manage.sh fixed."
        fi
        echo "Done. All scripts are now in Unix format."
        ;;
    generate-seed)
        shift
        if ! command -v node >/dev/null 2>&1; then
            echo "ERROR: Node.js is required to generate the seed."
            exit 1
        fi
        node scripts/market-data/generate-crypto-seed.mjs "$@"
        ;;
    generate-fx-seed)
        shift
        if ! command -v node >/dev/null 2>&1; then
            echo "ERROR: Node.js is required to generate the seed."
            exit 1
        fi
        node scripts/market-data/generate-fx-seed.mjs "$@"
        ;;
    seed-prices)
        FILE="${2:-scripts/market-data/seeds/crypto-prices-2024-11-04_2026-11-04.sql}"
        if [ ! -f "$FILE" ]; then
            echo "ERROR: Seed file not found: $FILE"
            echo "Generate it with: sh manage.sh generate-seed"
            exit 1
        fi
        echo "Starting PostgreSQL..."
        docker compose up -d postgres
        echo "Waiting for PostgreSQL..."
        ATTEMPTS=0
        until docker compose exec -T postgres pg_isready -U postgres >/dev/null 2>&1; do
            ATTEMPTS=$((ATTEMPTS + 1))
            if [ "$ATTEMPTS" -ge 30 ]; then
                echo "ERROR: PostgreSQL did not become ready in time."
                exit 1
            fi
            sleep 1
        done
        echo "Importing $FILE ..."
        docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$FILE"
        echo "Seed imported successfully."
        ;;
    clean-all)
        echo "WARNING: This operation will permanently delete ALL containers, volumes, and backups."
        echo -n "Type 'DELETE' to confirm destruction: "
        read CONFIRM
        if [ "$CONFIRM" = "DELETE" ]; then
            docker compose down -v
            docker volume rm -f millete_postgres_data 2>/dev/null
            rm -f backups/*.sql.gz
            echo "Destruction complete. Everything has been cleaned up."
        else
            echo "Aborted. No data was harmed."
        fi
        ;;
    *)
        echo "Usage: sh manage.sh [command]"
        echo ""
        echo "Commands:"
        echo "  start [--with-ai|--without-ai]  - Start services in the background"
        echo "  stop            - Stop running services without removing them"
        echo "  restart         - Quickly restart containers (ignores config/.env updates)"
        echo "  reload [--with-ai|--without-ai] - Rebuild images and recreate containers"
        echo "  down            - Stop and remove containers and networks"
        echo "  status          - Display container health and list recent backups"
        echo "  logs [svc]      - Tail logs (optionally filter by service name)"
        echo "  backup-now      - Trigger an instantaneous manual database backup"
        echo "  restore         - Launch interactive database restoration wizard"
        echo "  init            - Bootstrap volumes and host directory permissions"
        echo "  create-app-user - Create millete_app user in existing database"
        echo "  fix-scripts     - Convert script line endings to Unix format"
        echo "  generate-seed   - Generate the historical crypto price seed (requires Node.js)"
        echo "  generate-fx-seed - Generate the historical FX rate seed (requires Node.js)"
        echo "  seed-prices [f] - Import a price seed SQL file into the database"
        echo "  clean-all       - WIPE everything (Containers, volumes, and backups)"
        ;;
esac
