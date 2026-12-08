# Millete

Millete is a self-hosted personal finance app for tracking spending, managing budgets, and following your savings and investments.

## What you can do

- **See how your month is going.** Review your balance, income, expenses, and savings, and see how your spending compares with your budget.
- **Organize your transactions.** Categorize income and expenses and schedule recurring transactions.
- **Track savings goals.** Set personal goals or share a goal with others and record each person's contributions.
- **Track your investments.** Record portfolio activity and review your holdings and portfolio value.
- **Take your data with you.** Export your data as JSON, CSV, or PDF, and import data from a Millete JSON export.

## Quick start: self-host Millete

You'll need Git, Docker with Compose, and a shell that supports `sh`. On Windows, use Git Bash. To check that Compose is installed, run `docker compose version`.

1. **Clone the repository and copy the environment file.**

   ```sh
   git clone https://github.com/JesLoMar/millete.git
   cd millete
   cp .env.example .env
   ```

2. **Set your secrets.** Replace the example values for `DATABASE_PASSWORD`, `APP_DB_PASSWORD`, `POSTGRES_SUPERUSER_PASSWORD`, `JWT_SECRET`, and `JASYPT_ENCRYPTOR_PASSWORD` in `.env`. Use strong, randomly generated values, set `APP_DB_PASSWORD` to the same value as `DATABASE_PASSWORD`, and keep `.env` private.

3. **Initialize and start Millete.**

   ```sh
   sh manage.sh init
   sh manage.sh start
   ```

4. **Create your account.** On the machine running Docker, open [http://localhost:3000](http://localhost:3000) and create an account on the sign-in page. If you changed `FRONTEND_PORT`, use that port instead.

To access Millete from another machine, serve the web app over HTTPS and restrict direct access to its published ports. See [Manage your installation](#manage-your-installation) for troubleshooting, configuration changes, and backups.

## Manage your installation

Run [`manage.sh`](manage.sh) from the project root, where `.env` and `docker-compose.yml` are located. Run `sh manage.sh` without arguments to list the available commands.

### Start, stop, and troubleshoot

| Command | When to use it |
| --- | --- |
| `sh manage.sh init` | Prepare the database volume, backup directory, and helper scripts before the first start. |
| `sh manage.sh start` | Start Millete in the background, including after `stop` or `down`. |
| `sh manage.sh status` | Check container status and see recent backups. If the web app won't load, check the logs too. |
| `sh manage.sh logs [service]` | Follow logs for all services or for a specific service, such as `backend`, `frontend`, or `postgres`. Press `Ctrl+C` to stop viewing logs without stopping Millete. |
| `sh manage.sh restart` | Restart the existing containers without applying changes to `.env` or rebuilding images. |
| `sh manage.sh reload` | Apply changes to `.env` or update the app. This rebuilds images and recreates containers, which can briefly interrupt access. |
| `sh manage.sh stop` | Stop the running containers without removing them or deleting data. |
| `sh manage.sh down` | Remove the containers and networks while keeping the database volume and local backups. |

The [optional AI assistant](#enable-the-optional-ai-assistant) is off by default. You can use the web app without starting Verdict or configuring a model provider.

To recheck the frontend and backend images for security updates, run `docker compose build --no-cache frontend backend` from the project root. This refreshes the package layers without rebuilding PostgreSQL or restarting running containers. Scan the rebuilt images rather than containers that still use the previous images.

### Back up and restore your data

Before updating, run `sh manage.sh backup-now` while Millete is running. Confirm that a new `.sql.gz` file appears in `backups/` and store a copy on a separate device or server. This backs up the entire database, not just the personal data you can export as JSON from the app.

To restore a trusted backup, run `sh manage.sh restore` and choose a file from `backups/`. Plan for downtime: the script stops the backend before showing the list of backups. To cancel, enter `q` instead of selecting a file. If you confirm the restore, the script checks the backup before switching to it and keeps the previous database under a different name.

For database maintenance, historical data imports, and development checks, see [Repository scripts](#repository-scripts).

> **Do not use `clean-all` to stop or update Millete.** After you confirm, it removes the containers, database data, and local backups. Use `stop` or `down` to keep your data.

## Enable the optional AI assistant

The assistant uses **Verdict** to classify requests and an **OpenAI-compatible model provider** to extract details. Docker Compose starts Verdict when you turn on the assistant. Set up your model provider separately.

### Configure `.env`

Edit `.env` in the project root, not [`.env.example`](.env.example). You don't need to change [`docker-compose.yml`](docker-compose.yml), the frontend, or the [backend configuration](backend/src/main/resources/application.yml).

**If you run Ollama on the Docker host**, start Ollama and download the model with `ollama pull qwen3:4b-instruct`. Then add or update these settings in `.env`:

```dotenv
MILLETE_AI_ENABLED=true
MILLETE_AI_BASE_URL=http://host.docker.internal:11434/v1
MILLETE_AI_API_KEY=ollama
MILLETE_AI_MODEL=qwen3:4b-instruct
VERDICT_BASE_URL=http://verdict:8002
VERDICT_DECIDER=millete
```

Use `host.docker.internal` instead of `localhost`. From the backend container, `localhost` points to the container itself. If the connection fails, make sure Ollama is listening on an interface that Docker can reach. Don't expose the Ollama port to the internet. The value `ollama` is a placeholder, not a secret.

**If you use a hosted model provider**, set `MILLETE_AI_ENABLED=true` and replace the three model settings in `.env`:

| Key | Value |
| --- | --- |
| `MILLETE_AI_BASE_URL` | The provider's OpenAI-compatible API base URL, typically ending in `/v1`. Do not include `/chat/completions`; Millete appends it. |
| `MILLETE_AI_API_KEY` | The API key from your provider. Store it only in `.env`, not in source control, frontend variables, logs, or issue reports. |
| `MILLETE_AI_MODEL` | The provider's exact model ID. Choose a model that supports JSON object responses for chat completions. |

Keep the Verdict settings from the Ollama example when you use the bundled Verdict service. For a slow connection or response, adjust `MILLETE_AI_CONNECT_TIMEOUT` or `MILLETE_AI_READ_TIMEOUT` in `.env` (for example, `2s` and `60s`). A hosted model provider receives the text you submit to the assistant.

### Start, apply changes, or turn the assistant off

| Situation | Command |
| --- | --- |
| Start Millete with AI after the [initial setup](#quick-start-self-host-millete) | `sh manage.sh start --with-ai` |
| Enable AI on an existing installation or apply AI settings from `.env` | `sh manage.sh reload --with-ai` |
| Disable AI on an existing installation | Set `MILLETE_AI_ENABLED=false` in `.env`, then run `sh manage.sh reload --without-ai`. |
| Start Millete with AI disabled | `sh manage.sh start --without-ai` |

`--with-ai` enables the assistant and selects the `ai` Compose profile. `--without-ai` disables the assistant and stops Verdict. Neither flag changes `.env`. Setting `MILLETE_AI_ENABLED=true` in `.env` is not enough on its own: a plain `start` or `reload` doesn't select the `ai` profile. On an existing installation, use `reload`, not `restart`, to apply changes to `.env`.

Sign in and open the assistant from the dashboard. If it doesn't appear, check the Verdict logs with `docker compose --profile ai logs -f verdict`. If the assistant appears but can't process a request, check the backend logs with `sh manage.sh logs backend` and verify the model URL, model ID, and API key. The availability check covers Verdict, not the model provider.

## Repository scripts

You don't need to run anything in `scripts/` directly for a standard installation. Docker Compose runs the initial database scripts for you. Use the commands below for maintenance, market data updates, or development checks. Run them from the project root.

### Database setup and recovery

| File | What it does and how to use it |
| --- | --- |
| [`init-app-user.sh`](scripts/init-app-user.sh) | Creates the PostgreSQL account Millete uses and grants its database permissions. Docker Compose runs it when PostgreSQL initializes a new database volume. For an existing installation that needs the database account set up, run `sh manage.sh create-app-user` with PostgreSQL running. This does not create a web app account. |
| [`restore.sh`](scripts/restore.sh) | Restores a trusted `.sql.gz` backup into a temporary database, validates it, and only then switches to it. Run `sh manage.sh restore` rather than calling the script directly; the wrapper stops the backend before the restore and starts it again afterward. See [Back up and restore your data](#back-up-and-restore-your-data). |

If Git on Windows changed shell script line endings and you see `\r` errors, run `sh manage.sh fix-scripts` from Git Bash to normalize the supported scripts.

### Market data: generate files, then import them

The JSON catalogs tell the generators which prices to fetch. The generators use the shared provider code and builders to produce SQL and coverage reports. The daily updater runs both generators and saves complete batches under `scripts/market-data/seeds/daily/`. **Generating a file does not change the database.**

On a new Docker Compose installation, `init-app-user.sh` marks the first import as pending. The `market-seed` service runs `bootstrap-market-seed.sh`, waits for the database tables, and imports the bundled SQL and available daily batches in one transaction. If a batch fails, the initial import rolls back. Startup does not download prices or repeat the import on an already initialized database. To check the result, run `sh manage.sh logs market-seed`.

To generate or refresh seed files, install Node.js 20 or later and run the relevant command:

| Goal | Command |
| --- | --- |
| Generate a cryptocurrency seed and coverage report | `sh manage.sh generate-seed` |
| Generate an exchange rate seed and coverage report | `sh manage.sh generate-fx-seed` |
| Extend the daily batches through yesterday (UTC) | `node scripts/market-data/update-daily-seed.mjs` |
| Import one reviewed SQL seed into an existing installation | `sh manage.sh seed-prices path/to/seed.sql` |

Run the daily updater after providers publish their closing prices. It resumes after the last complete batch. Use `--to` to set an earlier cutoff or `--out-dir` to write batches to a separate directory. For the individual generators, use `--help` to see date and output options before regenerating a bundled file. Back up your database before a manual import, and only import SQL from sources you trust. Without a file argument, `seed-prices` imports the bundled **cryptocurrency** seed, not the exchange rates or the daily batches.

#### Market data file reference

| File | Purpose |
| --- | --- |
| [`market-data/README.md`](scripts/market-data/README.md) | Detailed guide to dates, provider coverage, generation, and import. |
| [`bootstrap-market-seed.sh`](scripts/market-data/bootstrap-market-seed.sh) | Runs the one-time import used by the `market-seed` service. |
| [`crypto-assets.json`](scripts/market-data/crypto-assets.json) | Lists supported cryptocurrencies, their identifiers, and their preferred price sources. |
| [`fx-pairs.json`](scripts/market-data/fx-pairs.json) | Lists the exchange rate pairs and their Yahoo Finance symbols. |
| [`generate-crypto-seed.mjs`](scripts/market-data/generate-crypto-seed.mjs) | Fetches and combines cryptocurrency prices, then writes a SQL seed and a coverage report. |
| [`generate-fx-seed.mjs`](scripts/market-data/generate-fx-seed.mjs) | Fetches exchange rates, checks coverage, and writes a SQL seed and a coverage report. |
| [`update-daily-seed.mjs`](scripts/market-data/update-daily-seed.mjs) | Runs both generators and saves a batch only when its required data is complete. |
| [`lib/providers.mjs`](scripts/market-data/lib/providers.mjs) | Fetches data from market data providers and normalizes their responses for the generators. |
| [`lib/seed-builder.mjs`](scripts/market-data/lib/seed-builder.mjs) | Provides date helpers, merges cryptocurrency price sources, and builds SQL and coverage reports. |
| [`lib/fx-seed-builder.mjs`](scripts/market-data/lib/fx-seed-builder.mjs) | Validates exchange rate pairs, calculates trading dates, and builds SQL and coverage reports. |
| [`crypto-prices-2024-11-04_2026-11-04.sql`](scripts/market-data/seeds/crypto-prices-2024-11-04_2026-11-04.sql) | Bundled cryptocurrency price history. |
| [`crypto-prices-2024-11-04_2026-11-04-coverage.md`](scripts/market-data/seeds/crypto-prices-2024-11-04_2026-11-04-coverage.md) | Coverage and sources by cryptocurrency for the bundled seed. |
| [`fx-rates-2026-01-01_2026-11-07.sql`](scripts/market-data/seeds/fx-rates-2026-01-01_2026-11-07.sql) | Bundled exchange rate history. |
| [`fx-rates-2026-01-01_2026-11-07-coverage.md`](scripts/market-data/seeds/fx-rates-2026-01-01_2026-11-07-coverage.md) | Coverage by currency pair for the bundled seed. |

### Development checks

| File | What it checks and how to run it |
| --- | --- |
| [`database-scripts.test.sh`](scripts/tests/database-scripts.test.sh) | Uses a stand-in for `psql` to check database account setup and restore failures. Run `sh scripts/tests/database-scripts.test.sh`. |
| [`market-seed-bootstrap.test.sh`](scripts/tests/market-seed-bootstrap.test.sh) | Uses a stand-in for `psql` to check when the bootstrap skips, imports, or leaves the import pending. Run `sh scripts/tests/market-seed-bootstrap.test.sh`. |
| [`market-seed-postgres.test.sh`](scripts/tests/market-seed-postgres.test.sh) | Checks rollback and retry against a real PostgreSQL server. Run `sh scripts/tests/market-seed-postgres.test.sh` **only** against an empty, freshly migrated, disposable database with the import marker pending. Point the PostgreSQL client at that database, set `SEED_ROOT` to the bundled `scripts/market-data/seeds` directory, and set `MILLETE_TEST_DISPOSABLE=true`. Never run it against an installation with data you want to keep. |
| [`market-seed.test.mjs`](scripts/tests/market-seed.test.mjs) | Checks price selection, coverage, and daily batch recovery. Run `node --test scripts/tests/market-seed.test.mjs`. |
